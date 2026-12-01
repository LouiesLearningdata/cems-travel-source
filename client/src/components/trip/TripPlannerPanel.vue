<template>
  <div class="tp">
    <!-- 顶部：AI 助手头 + 步骤胶囊 -->
    <div class="tp-head">
      <span class="tp-ai-badge">{{ tr('旅行规划') }}</span>
      <span class="tp-dest">{{ proposal?.destination || tr('目的地') }}</span>
      <span class="tp-range">{{ proposal?.start_date }} ~ {{ proposal?.end_date }}</span>
    </div>

    <div class="tp-steps">
      <button
        v-for="(s, i) in VISUAL_STEPS"
        :key="s.key"
        type="button"
        class="tp-step"
        :class="{ active: visualStep === i }"
        @click="goStep(s.start)"
      >
        <span class="tp-step-num">{{ i + 1 }}</span>
        <span class="tp-step-label">{{ tr(s.label) }}</span>
      </button>
    </div>

    <div class="tp-editorial-heading"><span>PLAN YOUR NEXT CHAPTER</span><h2>{{ tr(VISUAL_STEPS[visualStep].label) }}</h2><p>{{ visualStep+1 }} / {{ VISUAL_STEPS.length }} {{ tr('· 选择你们真正想体验的旅行。') }}</p></div>
    <p v-if="loadError" class="tp-warn" role="alert">{{ tr(loadError) }}</p>
    <div class="tp-save-status" role="status" :class="{failed: planSaveState==='failed'}"><span>{{ tr(planSaveState==='saving'?'正在保存规划条件…':planSaveState==='saved'?'规划条件已保存':planSaveState==='failed'?'保存未完成，当前填写仍保留在页面':'选择后自动保存到这次旅行') }}</span><button v-if="planSaveState==='failed'" type="button" @click="persistPlanInput">{{ tr('重试保存') }}</button></div>
    <nav v-if="visualStep===2 || visualStep===3" class="tp-substeps" :aria-label="tr('当前阶段内容')"><button v-for="index in (visualStep===2?[3,2]:[4,5])" :key="index" type="button" :aria-pressed="step===index" @click="goStep(index)">{{ tr(STEPS[index].label) }}</button></nav>
    <fieldset v-for="question in plannerQuestions.filter(q=>q.steps.some(index=>index===step))" :key="question.key" class="tp-question"><legend>{{ tr(question.label) }}</legend><div class="tp-choice-grid"><button v-for="option in question.options" :key="option" type="button" :aria-pressed="readPlannerChoice(styleConstraints,question.key)===option" @click="choosePreference(question.key,option)">{{ tr(option) }}</button></div></fieldset>
    <!-- 步骤内容 -->
    <div class="tp-body">
      <!-- ① 基本信息 -->
      <section id="planner-step-basic" v-show="step === 0" class="tp-panel">
        <div class="tp-ai-card">
          <span class="tp-ai-icon">✨</span>
          <span>{{ tr('先告诉我这次旅行的整体目标，比如想体验什么、节奏、预算。我会据此规划。') }}</span>
        </div>
        <div class="tp-info-row">
          <div class="tp-info-chip">📅 {{ proposal?.start_date }} ~ {{ proposal?.end_date }}</div>
          <!-- 人数可手动修改：默认取群成员数，改动后随规划输入一起落库（群成员共享） -->
          <div class="tp-info-chip tp-info-chip-edit" :title="memberCountHint">
            <span>👥</span>
            <button
              type="button"
              class="tp-count-btn"
              :disabled="memberCount <= MIN_MEMBER_COUNT"
              @click="changeMemberCount(memberCount - 1)"
            >
              −
            </button>
            <input
              v-model.number="memberCountInput"
              class="tp-count-input"
              type="number"
              :min="MIN_MEMBER_COUNT"
              :max="MAX_MEMBER_COUNT"
              @change="normalizeMemberCount"
            />
            <button
              type="button"
              class="tp-count-btn"
              :disabled="memberCount >= MAX_MEMBER_COUNT"
              @click="changeMemberCount(memberCount + 1)"
            >
              +
            </button>
            <span>{{ tr('人') }}</span>
          </div>
          <div class="tp-info-chip" :class="{ ok: proposal?.status === 'confirmed' }">
            {{ proposal?.status === 'confirmed' ? tr('已确认成团') : tr('待定提案') }}
          </div>
        </div>
        <section class="tp-area-select" :aria-label="tr('选择旅行地区')">
          <h3>{{ italianTrip?tr('这次想去意大利的哪里？'):tr('这次重点想去哪里？') }}</h3>
          <p class="tp-muted">{{ tr('可以多选城市或地区。选择会用于地区推荐和最后的路线编排。') }}</p>
          <div v-if="italianTrip" class="tp-area-grid"><button v-for="area in italyAreas" :key="area.name" type="button" :aria-pressed="selectedAreas.includes(area.name)" @click="toggleArea(area.name)"><span>{{ area.name }}</span><small>{{ area.english }}</small><em>{{ area.detail }}</em></button></div>
          <label class="tp-label" for="planner-custom-area">{{ italianTrip?tr('补充其他城市或具体区域（可选）'):tr('具体城市或地区') }}</label>
          <input id="planner-custom-area" v-model="customArea" class="tp-input" maxlength="160" :placeholder="tr('例如：博尔扎诺、科尔蒂纳；也可填写住宿附近的地区')" @change="persistPlanInput" />
          <p v-if="focusAreas.length" class="tp-area-summary">{{ tr('本次重点：') }}{{ focusAreas.join(' · ') }}</p>
        </section>
        <label class="tp-label" for="planner-goals">{{ tr('还有哪些特别想法？（可选）') }}</label>
        <textarea
          id="planner-goals"
          v-model="goals"
          class="tp-textarea"
          rows="2"
          maxlength="500"
          :placeholder="tr('例如：一定想看火山；人均预算约 300 欧元（注明是否包含酒店）')"
        />
      </section>

      <!-- ② 旅行风格 -->
      <section id="planner-step-style" v-show="step === 1" class="tp-panel">
        <div class="tp-ai-card tp-ai-card-lg">
          <span class="tp-ai-icon">🧭</span>
          <span>{{ stylePrompt || tr('这次想怎么玩？选一种主风格，我会据此推荐景点与安排节奏。') }}</span>
        </div>
        <div v-if="styleFollowups.length" class="tp-followups">
          <span v-for="(f, i) in styleFollowups" :key="i" class="tp-followup">{{ f }}</span>
        </div>
        <div class="tp-pace-grid"><button v-for="pace in paceChoices" :key="pace.key" type="button" :aria-pressed="styleKey===pace.key" @click="styleKey=pace.key"><strong>{{ tr(pace.label) }}</strong><small>{{ tr(pace.hint) }}</small></button></div>
        <details class="tp-more-styles" :open="!paceChoices.some(pace=>pace.key===styleKey) && Boolean(styleKey)"><summary>{{ tr('更多旅行风格（可选）') }}</summary><StylePicker v-model="styleKey" :styles="planningStyles.filter(style=>!paceChoices.some(pace=>pace.key===style.key))" /></details>
        <label class="tp-label">{{ tr('补充约束（可选）') }}</label>
        <input v-model="additionalConstraints" class="tp-input" maxlength="200" :placeholder="tr('已选条件会写在这里，也可补充无障碍需求或具体预算')" />
      </section>

      <!-- ③ 旅行攻略 -->
      <section id="planner-step-guide" v-show="step === 2" class="tp-panel">
        <PlannerRoutePicker v-if="italianTrip" :selected="selectedRouteId" :areas="selectedAreas" :days="tripDayCount" @select="chooseRoute" @clear="clearRoute" />
        <p v-else class="tp-muted">{{ tr('先了解目的地的玩法，再到下一步挑选景点和体验。系统会按日期和风格自动准备攻略，也可以导入自己的参考资料。') }}</p>
        <section class="tp-destination-guide" :aria-label="tr('目的地旅行攻略')">
          <h3>{{ proposal?.destination }} {{ tr('· 目的地攻略') }}</h3>
          <p class="tp-muted">{{ tr('AI 根据旅行日期、风格与已导入资料整理；开放时间和交通以实际公告为准。') }}</p>
          <p v-if="recommending" role="status" aria-live="polite">{{ recommendProgress }}{{ tr('（已用') }} {{ recommendElapsed }}s）</p>
          <p v-if="recommendError" class="tp-warn" role="alert">{{ recommendError }} <button type="button" class="tp-link" @click="runRecommend">{{ tr('重试整理') }}</button></p>
          <template v-if="recommendation">
            <p v-if="recommendation.best_season" class="tp-muted">{{ recommendation.best_season }}</p>
            <ul v-if="climateTips.length || warningTips.length" class="tp-guide-notes"><li v-for="tip in [...climateTips, ...warningTips]" :key="tip">{{ tip }}</li></ul>
            <section v-for="group in regionGroups" :key="group.title" class="tp-guide-category">
              <h4>{{ group.title }}</h4>
              <article v-for="item in group.items" :key="item.name" class="tp-guide-entry">
                <div><h5>{{ item.name }}</h5><small>{{ item.category || group.title }}{{ item.visit_duration ? tr(' · 建议 ')+item.visit_duration : '' }}</small></div>
                <p>{{ item.reason }}</p>
              </article>
            </section>
            <p v-if="recommendation.festivals.length" class="tp-muted">{{ tr('当期节庆：') }}{{ recommendation.festivals.map(item => item.name).join('、') }}</p>
            <p class="tp-area-summary">{{ tr('看过攻略后，下一步把想体验的内容加入清单。') }}</p>
          </template>
        </section>
        <div class="tp-community-note">{{ tr('更多灵感也可以来自同学。') }}<RouterLink to="/shares">{{ tr('查看同学路线分享') }}</RouterLink>{{ tr('，与编辑示例一起作为自己的旅行参考。') }}</div>
        <details class="tp-guide-import" :open="!!guide"><summary>{{ tr('导入其他平台的路线与攻略') }} <span>{{ guide?tr('已导入：')+guide.title:tr('链接 / 截图 / 文字') }}</span></summary>
        <div class="tp-ai-card">
          <span class="tp-ai-icon">📄</span>
          <span>{{ tr('如果你有小红书 / 携程攻略，贴链接、传截图或直接粘文字，我会解析成结构化行程参考。') }}</span>
        </div>
        <div class="tp-tabs">
          <button type="button" class="tp-tab" :class="{ on: guideTab === 'link' }" @click="guideTab = 'link'">{{ tr('🔗 链接') }}</button>
          <button type="button" class="tp-tab" :class="{ on: guideTab === 'screenshot' }" @click="guideTab = 'screenshot'">{{ tr('🖼️ 截图') }}</button>
          <button type="button" class="tp-tab" :class="{ on: guideTab === 'text' }" @click="guideTab = 'text'">{{ tr('📝 文字') }}</button>
        </div>

        <div v-if="guideTab === 'link'" class="tp-tab-body">
          <div class="tp-row">
            <input v-model="guideLink" class="tp-input" :placeholder="tr('粘贴攻略链接（https://…）')" />
            <button type="button" class="tp-btn" :disabled="guideParsing" @click="parseGuideLink">{{ tr('解析') }}</button>
          </div>
          <div class="tp-muted">{{ tr('小红书/携程反爬较强，失败请改用文字粘贴。') }}</div>
        </div>

        <div v-else-if="guideTab === 'screenshot'" class="tp-tab-body">
          <div class="tp-shots">
            <div v-for="(s, i) in screenshots" :key="i" class="tp-shot">
              <img :src="`data:${s.mimeType};base64,${s.base64}`" />
              <button class="tp-shot-del" @click="screenshots.splice(i, 1)">✕</button>
            </div>
            <label v-if="screenshots.length < 4" class="tp-shot-add">
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden @change="onScreenshotsChange" />
              <span>＋<br />{{ tr('上传') }}</span>
            </label>
          </div>
          <button type="button" class="tp-btn" :disabled="!screenshots.length || guideParsing" @click="parseGuideScreenshots"> {{ tr('识别截图（') }}{{ screenshots.length }} {{ tr('张）') }} </button>
        </div>

        <div v-else class="tp-tab-body">
          <textarea v-model="guideText" class="tp-textarea" rows="6" maxlength="12000" :placeholder="tr('把攻略正文复制粘贴到这里…')" />
          <button type="button" class="tp-btn" :disabled="guideText.trim().length < 20 || guideParsing" @click="parseGuideText">{{ tr('解析攻略') }}</button>
        </div>

        <div v-if="guideFailHint" class="tp-warn">⚠️ {{ guideFailHint }}</div>
        <div v-if="guide" class="tp-guide-result">
          <div class="tp-guide-head">
            <span>📄 {{ guide.title || tr('解析成功') }}</span>
            <button class="tp-link" @click="clearGuide">{{ tr('清除') }}</button>
          </div>
          <div class="tp-chips tp-chips-static">
            <span v-for="s in guide.spots" :key="s.name">🎡 {{ s.name }}</span>
            <span v-for="f in guide.foods" :key="f.name">🍜 {{ f.name }}</span>
          </div>
        </div>
        </details>
        <div v-if="guide" class="tp-guide-reading">
          <h3>{{ guide.title || tr('我的旅行攻略') }}</h3>
          <ul class="tp-notice-list"><li v-for="hint in guide.route_hints" :key="hint">{{ hint }}</li></ul>
          <p v-for="tip in guide.tips" :key="tip" class="tp-muted">{{ tip }}</p>
          <p v-if="guide.notes" class="tp-muted">{{ guide.notes }}</p>
          <p class="tp-area-summary">{{ tr('已整理') }} {{ sourceChoices.length }} {{ tr('个候选安排，下一步选择真正想去的内容。') }}</p>
        </div>
      </section>

      <!-- ④ 地点选择 -->
      <section id="planner-step-region" v-show="step === 3" class="tp-panel">
        <div class="tp-ai-card">
          <span class="tp-ai-icon">✨</span>
          <span>{{ tr('先从攻略中挑选想去的内容，下方会结合攻略、日期和风格自动补充推荐。加入想去清单的安排，会优先用于行程规划。') }}</span>
        </div>
        <div v-if="sourceChoices.length" class="tp-guide-choices">
          <h3>{{ tr('从攻略中选择') }}</h3>
          <p class="tp-muted">{{ tr('攻略提供灵感，按兴趣逐项选择，不会默认全部加入。') }}</p>
          <div class="tp-source-grid">
            <button v-for="item in sourceChoices" :key="item.name" type="button" class="tp-source-choice" :aria-pressed="selectedPois.includes(item.name)" @click="togglePoi(item.name)">
              <small>{{ tr(item.kind) }} · {{ selectedPois.includes(item.name) ? tr('已加入') : tr('点击加入') }}</small>
              <strong>{{ item.name }}</strong><span v-if="item.reason">{{ item.reason }}</span>
            </button>
          </div>
        </div>
        <div class="tp-selection-overview"><strong>{{ tr('已选') }} {{ selectedPois.length }} {{ tr('个安排') }}</strong><span>{{ tr('攻略与下方推荐共享同一份想去清单。') }}</span></div>
        <details v-if="selectedPois.length" class="tp-selected-list"><summary>{{ tr('检查想去清单') }}</summary><button v-for="name in selectedPois" :key="name" type="button" @click="togglePoi(name)">{{ name }} ×</button></details>
        <div class="tp-extra-place"><label class="tp-label" for="planner-extra-place">{{ tr('还想去清单以外的景点？') }}</label><div><input id="planner-extra-place" v-model="extraPlace" class="tp-input" maxlength="100" :placeholder="tr('填写景点名称，生成时再核实位置与接驳')" @keydown.enter.prevent="addExtraPlace" /><button type="button" class="tp-btn" :disabled="!extraPlace.trim()" @click="addExtraPlace">{{ tr('加入清单') }}</button></div></div>
        <details class="tp-food-note"><summary>{{ tr('用餐区域与当地特色提示') }}</summary><p>{{ tr('用餐可结合当天游览区域或住宿周边安排。可向助手了解当地特色，不指定餐厅，也不占用行程时间。') }}</p></details>
        <h3>{{ sourceChoices.length ? tr('结合攻略补充推荐') : tr('发现目的地') }}</h3>
        <div class="tp-actions">
          <button v-if="recommendation || recommendError" type="button" class="tp-btn tp-btn-primary" :disabled="recommending" @click="runRecommend">
            {{ recommending ? tr('推荐生成中…') : recommendError ? tr('重试推荐') : tr('重新生成推荐') }}
          </button>
          <span v-if="recommending" class="tp-progress" role="status" aria-live="polite">
            {{ recommendProgress }}{{ tr('（已用') }} {{ recommendElapsed }}s）
          </span>
        </div>
        <p v-if="recommendError" class="tp-warn" role="alert">{{ recommendError }}</p>

        <div v-if="recommendation" class="tp-region">
          <div class="tp-region-head">
            <span class="tp-region-dest">📍 {{ recommendation.destination }}</span>
          </div>
          <!-- 最佳季节：独立成条，避免与目的地挤在同一行 -->
          <div v-if="recommendation.best_season" class="tp-region-note">
            <span class="tp-region-note-icon">🌸</span>
            <span>{{ recommendation.best_season }}</span>
          </div>
          <!-- 气候/提醒原为整段平铺，现按句切条分组展示 -->
          <div v-if="climateTips.length || warningTips.length" class="tp-region-notice">
            <div v-if="climateTips.length" class="tp-notice-block">
              <div class="tp-region-title">{{ tr('🌤️ 天气与穿衣') }}</div>
              <ul class="tp-notice-list">
                <li v-for="(t, i) in climateTips" :key="`c${i}`">
                  <span class="tp-notice-dot"></span><span>{{ t }}</span>
                </li>
              </ul>
            </div>
            <div v-if="warningTips.length" class="tp-notice-block">
              <div class="tp-region-title">{{ tr('⚠️ 出行提醒') }}</div>
              <ul class="tp-notice-list">
                <li v-for="(t, i) in warningTips" :key="`w${i}`" class="kind-warn">
                  <span class="tp-notice-dot"></span><span>{{ t }}</span>
                </li>
              </ul>
            </div>
          </div>

          <div v-for="grp in regionGroups" :key="grp.title" class="tp-region-group">
            <div class="tp-region-title">{{ grp.title }} <span class="tp-muted">{{ grp.items.length }} {{ tr('个推荐') }}</span></div>
            <div class="tp-recommendation-grid"><RecommendationCard v-for="p in grp.items" :key="p.name" :poi="p" :destination="proposal?.destination || recommendation.destination" :kind="grp.title" :selected="selectedPois.includes(p.name)" @toggle="togglePoi(p.name)" /></div>
            <p v-if="!grp.items.length" class="tp-muted">{{ tr('这一类暂时没有推荐，可保留为空。') }}</p>
          </div>
          <div v-if="recommendation.festivals.length" class="tp-region-group">
            <div class="tp-region-title">{{ tr('🎉 当期节庆') }}</div>
            <div class="tp-chips tp-chips-static">
              <span v-for="f in recommendation.festivals" :key="f.name">{{ f.name }}<em v-if="f.month">（{{ f.month }}）</em></span>
            </div>
          </div>
        </div>
      </section>

      <!-- ⑤ 来回信息 -->
      <section id="planner-step-meet" v-show="step === 4" class="tp-panel">
        <div class="tp-ai-card"><span>{{ dayTrip ? tr('一日游只需告诉我从哪里出发，默认当天返回同一地点。') : tr('告诉我从哪里出发，以及行程在哪里结束，我会衔接去程与返程。') }} {{ tr('时间和车票可以之后补充。') }}</span></div>
        <div class="tp-journey-main">
          <label class="tp-label" for="planner-origin">{{ tr('从哪里出发') }}</label>
          <input id="planner-origin" v-model="journey.origin" class="tp-input" maxlength="100" :placeholder="tr('例如：圣加仑大学、苏黎世 HB、酒店或住址')" />
          <label class="tp-label" for="planner-start-time">{{ tr('出发时间（可选）') }}</label>
          <input id="planner-start-time" v-model="journey.startTime" type="datetime-local" class="tp-input" />
          <label class="tp-label" for="planner-end-mode">{{ tr('游玩结束后') }}</label>
          <select id="planner-end-mode" v-model="journey.endMode" class="tp-input">
            <option value="same">{{ dayTrip ? tr('当天返回出发地') : tr('返回出发地') }}</option>
            <option value="other">{{ tr('前往其他地点结束') }}</option>
            <option value="open">{{ tr('暂不安排返程') }}</option>
          </select>
          <template v-if="journey.endMode === 'other'">
            <label class="tp-label" for="planner-end-place">{{ tr('在哪里结束 / 之后去哪里') }}</label>
            <input id="planner-end-place" v-model="journey.endPlace" class="tp-input" maxlength="100" :placeholder="tr('例如：圣加仑火车站、下一个城市或机场')" />
          </template>
          <p v-if="journeySummary(journey, dayTrip)" class="tp-area-summary">{{ journeySummary(journey, dayTrip) }}</p>
        </div>
        <details class="tp-transport-details" :open="hasTransportDetails">
          <summary>{{ tr('补充交通与车票（可选）') }}</summary>
          <p class="tp-muted">{{ tr('已有车票、航班，或需要在目的地集合时再填写。未确定具体时间也能规划。') }}</p>
        <!-- 到达：上传落地航班凭证 → 填到达时刻 / 到达机场 -->
        <div class="tp-meet-card">
          <div class="tp-meet-head">
            <span class="tp-meet-title">{{ tr('抵达目的地') }}</span>
            <label class="tp-upload" :class="{ busy: meetParsing.arrival }">
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden @change="onMeetVoucher($event, 'arrival')" />
              <span>{{ meetParsing.arrival ? tr('识别中…') : tr('🖼️ 上传到达凭证') }}</span>
            </label>
          </div>
          <div class="tp-grid2">
            <div>
              <label class="tp-label">{{ tr('到达时间') }}</label>
              <input v-model="myInfo.arrival_time" class="tp-input" :placeholder="tr('如 2026-10-08 14:30')" />
            </div>
            <div>
              <label class="tp-label">{{ tr('到达地点') }}</label>
              <input v-model="myInfo.arrival_place" class="tp-input" :placeholder="tr('如 圣加仑火车站 / 苏黎世机场')" />
            </div>
          </div>
          <div>
            <label class="tp-label">{{ tr('到达方式') }}</label>
            <div class="tp-chips">
              <button
                v-for="m in METHOD_OPTIONS"
                :key="m.value"
                type="button"
                class="tp-chip"
                :class="{ on: myInfo.arrival_method === m.value }"
                @click="myInfo.arrival_method = m.value"
              >{{ tr(m.label) }}</button>
            </div>
          </div>
          <div v-if="meetHint.arrival" class="tp-upload-hint">{{ tr('✅ 已识别（到达）：') }}{{ meetHint.arrival }}</div>
        </div>

        <!-- 离开：上传返程航班凭证 → 填离开时刻 / 出发机场 -->
        <div class="tp-meet-card">
          <div class="tp-meet-head">
            <span class="tp-meet-title">{{ tr('离开目的地') }}</span>
            <label class="tp-upload" :class="{ busy: meetParsing.departure }">
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden @change="onMeetVoucher($event, 'departure')" />
              <span>{{ meetParsing.departure ? tr('识别中…') : tr('🖼️ 上传离开凭证') }}</span>
            </label>
          </div>
          <div class="tp-grid2">
            <div>
              <label class="tp-label">{{ tr('离开时间') }}</label>
              <input v-model="myInfo.departure_time" class="tp-input" :placeholder="tr('如 2026-10-12 18:00')" />
            </div>
            <div>
              <label class="tp-label">{{ tr('离开地点') }}</label>
              <input v-model="myInfo.departure_place" class="tp-input" :placeholder="tr('如 圣加仑火车站 / 苏黎世机场')" />
            </div>
          </div>
          <div>
            <label class="tp-label">{{ tr('离开方式') }}</label>
            <div class="tp-chips">
              <button
                v-for="m in METHOD_OPTIONS"
                :key="m.value"
                type="button"
                class="tp-chip"
                :class="{ on: myInfo.departure_method === m.value }"
                @click="myInfo.departure_method = m.value"
              >{{ tr(m.label) }}</button>
            </div>
          </div>
          <div v-if="meetHint.departure" class="tp-upload-hint">{{ tr('✅ 已识别（离开）：') }}{{ meetHint.departure }}</div>
        </div>
        </details>
        <label class="tp-label" for="planner-member-notes">{{ tr('个人备注（可选）') }}</label>
        <textarea id="planner-member-notes" v-model="myInfo.notes" class="tp-textarea" rows="2" maxlength="500" :placeholder="tr('如：不自驾、希望晚饭前回家')" />
        <label class="tp-label">{{ tr('我想玩（回车添加）') }}</label>
        <div class="tp-tag-input">
          <span v-for="(t, i) in myInfo.interests" :key="t + i" class="tp-tag">
            {{ t }}<button @click="myInfo.interests.splice(i, 1)">✕</button>
          </span>
          <input v-model="interestInput" class="tp-tag-field" :placeholder="tr('如 雪山、巧克力，回车添加')" @keyup.enter="addInterest" />
        </div>
        <div class="tp-actions">
          <button type="button" class="tp-btn tp-btn-primary" :disabled="savingMemberInfo" @click="saveMyInfo(false)">{{ tr('保存我的信息') }}</button>
          <span class="tp-muted">{{ tr('已填写') }} {{ memberInfos.length }}/{{ memberCount }} {{ tr('人') }}</span>
        </div>

        <div v-if="memberInfos.length" class="tp-members">
          <div v-for="m in memberInfos" :key="m.user_id" class="tp-member">
            <span class="tp-member-name">{{ m.nickname }}</span>
            <span class="tp-member-info">{{ memberJourneySummary(m) }}</span>
          </div>
        </div>
      </section>

      <!-- ⑥ 住宿信息 -->
      <section id="planner-step-lodging" v-show="step === 5" class="tp-panel">
        <div class="tp-ai-card">
          <span class="tp-ai-icon">🏨</span>
          <span>{{ tr('写下每晚住的地址（酒店、民宿或任何住处都可以），定位后它就是每天的出发点和返回点，换住处那天会安排好衔接。不填也能生成，只是不会贴合住处位置。', 'Add the address you stay at each night: a hotel, a rental or any other place. Once located, it becomes the start and end of each day, and moving days are linked up. You can leave it empty.') }}</span>
        </div>

        <StayAdvisor v-if="!dayTrip && proposal" :proposal-id="proposalId" :destination="proposal.destination" :start-date="proposal.start_date" :end-date="proposal.end_date" :guests="memberCount" :points="stayPoints" :unresolved="stayUnresolved" @use="useAdvisedStay" />
        <p v-if="dayTrip && !cleanedLodgings.length" class="tp-area-summary">{{ tr('这是一日游，通常无需住宿，可以直接下一步。') }}</p>
        <div v-for="(stay, i) in lodgings" :key="i" class="tp-meet-card">
          <div class="tp-meet-head">
            <span class="tp-meet-title">{{ tr('🏨 第') }} {{ i + 1 }} {{ tr('段住宿') }}</span>
            <button type="button" class="tp-btn tp-btn-ghost" @click="removeLodging(i)">{{ tr('✕ 删除') }}</button>
          </div>
          <div class="tp-grid2">
            <div>
              <label class="tp-label" :for="'stay-address-' + i">{{ tr('地址', 'Address') }}</label>
              <div class="tp-stay-address">
                <input :id="'stay-address-' + i" v-model="stay.address" class="tp-input" :placeholder="tr('如 Gymnasiumstraße 85, 1190 Wien', 'e.g. Gymnasiumstraße 85, 1190 Wien')" maxlength="300" @input="stay.lat = null; stay.lon = null; stayLocateState[i] = ''" @blur="locateStay(i)" />
                <button type="button" class="tp-btn tp-btn-ghost" :disabled="!stay.address.trim() || stayLocateState[i] === 'busy'" @click="locateStay(i, true)">{{ stayLocateState[i] === 'busy' ? tr('定位中…', 'Locating…') : tr('📍 定位', '📍 Locate') }}</button>
              </div>
              <p class="tp-stay-status" :class="{ ok: stayLocated(stay), miss: stayLocateState[i] === 'miss' }" aria-live="polite">{{ stayLocated(stay) ? tr('已定位，会用作每天的起点和终点', 'Located: used as the start and end of each day') : stayLocateState[i] === 'miss' ? tr('没找到这个地址，可以写得更完整一些（街道、门牌、邮编、城市）', 'Address not found. Add street, number, postcode and city.') : stay.address.trim() ? tr('还没定位', 'Not located yet') : '' }}</p>
            </div>
            <div>
              <label class="tp-label">{{ tr('名称（可选）', 'Name (optional)') }}</label>
              <input v-model="stay.name" class="tp-input" :placeholder="tr('如 Hotel Central，可以不填', 'e.g. Hotel Central, optional')" maxlength="120" />
            </div>
          </div>
          <div class="tp-grid2">
            <div>
              <label class="tp-label">{{ tr('入住日期') }}</label>
              <input v-model="stay.check_in" type="date" class="tp-input" />
            </div>
            <div>
              <label class="tp-label">{{ tr('退房日期') }}</label>
              <input v-model="stay.check_out" type="date" class="tp-input" />
            </div>
          </div>
          <div>
            <label class="tp-label">{{ tr('入住成员（不选 = 全体成员）') }}</label>
            <div class="tp-chips">
              <button
                v-for="m in crewMembers"
                :key="m.uid"
                type="button"
                class="tp-chip"
                :class="{ on: stay.members.includes(m.nickname) }"
                @click="toggleLodgingMember(stay, m.nickname)"
              >{{ m.nickname }}</button>
            </div>
          </div>
          <div>
            <label class="tp-label">{{ tr('备注') }}</label>
            <input v-model="stay.notes" class="tp-input" :placeholder="tr('如 含早餐、需要接送（可留空）')" />
          </div>
        </div>

        <div class="tp-actions">
          <button type="button" class="tp-btn tp-btn-primary" @click="addLodging">{{ tr('＋ 添加一段住宿') }}</button>
          <label class="tp-upload" :class="{ busy: lodgingParsing }">
            <input type="file" accept="image/jpeg,image/png,image/webp" hidden @change="onLodgingVoucher" />
            <span>{{ lodgingParsing ? tr('识别中…') : tr('🖼️ 上传预订截图识别') }}</span>
          </label>
          <span class="tp-muted">{{ tr('已添加') }} {{ cleanedLodgings.length }} {{ tr('段（可留空）') }}</span>
        </div>
        <div v-if="lodgingHint" class="tp-upload-hint">{{ tr('✅ 已识别：') }}{{ lodgingHint }}{{ tr('（请核对日期与位置）') }}</div>
      </section>

      <!-- ⑦ 生成与微调 -->
      <section id="planner-step-gen" v-show="step === 6" class="tp-panel">
        <div class="tp-plan-brief"><div><span>{{ tr('旅行重点') }}</span><strong>{{ planningDestination }}</strong></div><div><span>{{ tr('路线参考') }}</span><strong>{{ selectedRoute?.title||tr('按你的地点偏好编排') }}</strong></div><div><span>{{ tr('已经选好') }}</span><strong>{{ selectedPois.length }} {{ tr('个安排 ·') }} {{ cleanedLodgings.length }} {{ tr('段住宿') }}</strong></div></div>
        <div v-if="selectedRoute&&!generating" class="tp-preview-control"><div><strong>{{ tr('先看看路线排出来是什么样。') }}</strong><p>{{ tr('示例预览只展示阅读效果，不保存、不替换现有大纲；真实生成会加入来回、住宿等约束。') }}</p></div><button type="button" class="tp-btn" :aria-expanded="showRoutePreview" @click="showRoutePreview=!showRoutePreview">{{ showRoutePreview?tr('收起示例预览'):tr('预览所选路线') }}</button></div>
        <div v-if="showRoutePreview&&sampleOutline" class="tp-example-preview"><p class="tp-warn">{{ tr('编辑示例预览 · 不代表 AI 生成结果；实际日期不足时需要裁剪，运营与天气待核实。') }}</p><OutlineView :outline="sampleOutline" :active-date="previewDate" hide-meeting preview @select-date="previewDate=previewDate===$event?'':$event" /></div>

        <div v-if="!outline || generating" class="tp-generate">
          <div class="tp-ai-card">
            <span class="tp-ai-icon">🚀</span>
            <span>{{ tr('我会综合「风格 + 勾选地点 + 攻略 + 天气 +') }} {{ memberInfos.length }} {{ tr('位成员的来回信息') }}{{ cleanedLodgings.length ? tf(' + {0} 段住宿', [cleanedLodgings.length]) : '' }}{{ tr('」生成逐日行程，并按每个城市可用的当地交通工具，给出地点之间的出行方式（线路 / 耗时 / 票价）。') }}</span>
          </div>
          <div v-if="!generating" class="tp-cost-note"> {{ tr('⏳ 生成含逐日行程与各城市当地交通方案，内容较多，通常需要 5～15 分钟。') }} </div>
          <button type="button" class="tp-btn tp-btn-xl" :disabled="generating" @click="generate">
            {{ generating ? tr('AI 规划中…') : tr('🚀 生成行程大纲') }}
          </button>
          <div v-if="generating" class="tp-thinking">
            <div class="tp-thinking-stage">
              <span class="tp-spinner" aria-hidden="true" />
              <span>{{ genMessage || tr('AI 正在规划…') }}</span>
            </div>
            <div class="tp-thinking-hint"> {{ tr('生成在服务端后台进行，通常需要 5～15 分钟。你可以先去做别的事——切换页面、刷新甚至关掉浏览器再回来，生成都会继续，回来接着看进度即可。') }} </div>
            <button type="button" class="tp-btn tp-btn-ghost" @click="cancelGenerate">{{ tr('✕ 取消生成') }}</button>
          </div>
        </div>

        <template v-else>
          <div class="tp-savebar" :class="outlineSaveState">
            <span v-if="outlineSaveState === 'saved'">{{ tr('✅ 已保存（第') }} {{ outlineVersion }} {{ tr('版）· 群成员可见') }}</span>
            <span v-else-if="outlineSaveState === 'saving'">{{ tr('💾 正在保存…') }}</span>
            <span v-else-if="outlineSaveState === 'failed'">{{ tr('⚠️ 保存失败') }}</span>
            <span v-else class="tp-muted">{{ tr('未存档') }}</span>
            <button class="tp-link" @click="regenerate">{{ tr('🔄 重新生成') }}</button>
          </div>
          <!-- 行程地图：按日期查看地点位置与地点之间的出行方式，可直接调整当天顺序 -->
          <div class="tp-map">
            <div class="tp-map-head">
              <span class="tp-map-title">{{ tr('🗺 行程地图') }}</span>
              <span class="tp-map-hint"> {{ tr('点击景点查看照片与介绍，点击虚线在 Google Maps 查看两站间的交通。', 'Select a stop for photos and details, or a dashed line for directions in Google Maps.') }} </span>
            </div>
            <TripMapView
              :destination="proposal?.destination"
              :days="mapDays"
              :lodgings="cleanedLodgings"
              :active-date="activeDate"
              movable
              height="360px"
              @select-date="activeDate = $event"
              @move-place="onMovePlace"
            />
            <div v-if="!mapPointCount" class="tp-map-empty"> {{ tr('地点暂无坐标，无法在地图上定位；可以让旅行助手补充地点坐标', 'These stops have no coordinates yet. Ask the trip assistant to add them.') }} </div>
          </div>

          <OutlineView :outline="outline" :destination="proposal?.destination" :active-date="activeDate" @select-date="onSelectOutlineDay" />

          <div class="tp-apply">
            <button type="button" class="tp-btn tp-btn-primary" :disabled="applying" @click="applyOutline"> {{ tr('✓ 应用到正式行程') }} </button>
            <span class="tp-muted">{{ tr('AI 条目替换旧 AI 条目，手工添加的保留') }}</span>
          </div>
        </template>
      </section>
    </div>

    <!-- 底部导航 -->
    <div class="tp-foot">
      <button type="button" class="tp-btn" :disabled="step === 0" @click="goStep(VISUAL_STEPS[Math.max(0,visualStep-1)].start)">{{ tr('‹ 上一步') }}</button>
      <div class="tp-dots">
        <span v-for="(s, i) in VISUAL_STEPS" :key="s.key" class="tp-dot" :class="{ on: visualStep === i }" />
      </div>
      <button v-if="step < STEPS.length - 1" type="button" class="tp-btn tp-btn-primary" @click="next">{{ tr('下一步 ›') }}</button>
      <button v-else type="button" class="tp-btn tp-btn-primary" @click="$emit('done')">{{ tr('完成') }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useTripRuntime } from './tripRuntime'
import { t as tr, locale } from '@/i18n'
import { translateTemplate as tf } from '@/i18n/legacy'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { plannerQuestions, readPlannerChoice, writePlannerChoice, plannerFreeNotes, replacePlannerFreeNotes, type PlannerChoiceKey } from '@/utils/plannerChoices'
import { record } from '../../../../server/shared/assistant'
import { registerAssistantPage } from '@/utils/assistantBridge'
import { PLANNER_STEPS, guideChoices, guideRecommendationGoals, emptyJourney, readJourneyNotes, writeJourneyNotes, journeySummary, journeyGenerationNotes } from '@/utils/plannerFlow'
import { useRegionRecommendation } from '@/composables/useRegionRecommendation'
import { ElMessage } from 'element-plus'
import type { TravelProposal, MemberView } from '@/stores/group'
import StayAdvisor from './StayAdvisor.vue'
import type { StopPoint } from '../../../../server/shared/meetup'
import type { TripMemberInfo } from '@/stores/agent'
import {
  AgentApiError,
  type ParsedGuide,
  type Outline,
  type OutlineJob,
  type RegionRecommendation,
  type RecommendPayload,
  type LodgingStay,
} from '@/utils/agentApi'
import StylePicker from './StylePicker.vue'
import RecommendationCard from './RecommendationCard.vue'
import PlannerRoutePicker from './PlannerRoutePicker.vue'
import { isItaly, italyAreas, planningContext, routeById, routePreview, PlannerRoute } from '@/data/planner-routes'
import OutlineView from '@/components/itinerary/OutlineView.vue'
import TripMapView, { type MapDay } from './TripMapView.vue'
import { normalizeStay, stayLocated, locateAddress } from '@/utils/lodging'
import { TRIP_STYLES } from '@/constants'
import { alignSegments, swapPlacesKeepingTransport } from '@/utils/transport'

/** groupId 可选：个人提案没有群组；members 由父级传入本次旅行的参与人 */
const props = defineProps<{ proposalId: number; groupId?: number; members?: MemberView[] }>()
const emit = defineEmits<{ (e: 'done'): void }>()

const runtime = useTripRuntime(), group = runtime.group, agentStore = runtime.agent
const uid = runtime.auth.uid
const { askStyle,recommendRegionStream,parseGuide,parseBookingVoucher,startOutlineJob,getOutlineJob,findLatestOutlineJob,cancelOutlineJob } = runtime.api
/** 本次旅行的参与人：优先用父级传入（个人提案没有群成员名单） */
const crewMembers = computed(() => props.members ?? group.members)

const STEPS = PLANNER_STEPS
const VISUAL_STEPS = [
  {key:'basic',label:'基本条件',start:0}, {key:'style',label:'旅行偏好',start:1},
  {key:'places',label:'选择景点',start:3}, {key:'connections',label:'交通与住宿',start:4},
  {key:'review',label:'检查并生成',start:6},
]
const visualStep = computed(()=>step.value<2?step.value:step.value<4?2:step.value<6?3:4)
const planSaveState = ref<'idle'|'saving'|'saved'|'failed'>('idle')
const savedStyle = ref<Record<string,unknown>>({})
let savedInput: import('@/stores/agent').TripPlanInput | null = null
let saveTimer: ReturnType<typeof setTimeout> | undefined
let syncingAssistant = false
function choosePreference(key:PlannerChoiceKey, value:string) {
  try { styleConstraints.value=writePlannerChoice(styleConstraints.value,key,value);void persistPlanInput() }
  catch(error) { ElMessage.warning(error instanceof Error?error.message:tr('选择未保存')) }
}

const METHOD_OPTIONS = [
  { value: 'flight', label: '✈️ 飞机' },
  { value: 'train', label: '🚆 火车' },
  { value: 'bus', label: '🚌 大巴' },
  { value: 'car', label: '🚗 自驾' },
  { value: 'other', label: '📍 其他' },
] as const

const proposal = computed<TravelProposal | null>(
  () => group.proposals.find((p) => p.id === props.proposalId) || null
)
/** 出行人数上下限（防止误输入 0 或超大值） */
const MIN_MEMBER_COUNT = 1
const MAX_MEMBER_COUNT = 99
/** 手动指定的出行人数；null 表示跟随参与人数 */
const memberCountOverride = ref<number | null>(null)
const memberCount = computed(() => memberCountOverride.value ?? (crewMembers.value.length || MIN_MEMBER_COUNT))
/** 人数输入框：输入即更新覆盖值（不落库），失焦/回车再由 normalizeMemberCount 落库 */
const memberCountInput = computed({
  get: () => memberCount.value,
  set: (v: number) => {
    const n = Math.round(Number(v))
    if (Number.isFinite(n) && n >= MIN_MEMBER_COUNT && n <= MAX_MEMBER_COUNT) {
      memberCountOverride.value = n === crewMembers.value.length ? null : n
    }
  },
})
const memberCountHint = computed(() =>
  memberCountOverride.value === null
    ? tf('默认按参与人数（{0} 人）计算，可手动修改', [crewMembers.value.length || MIN_MEMBER_COUNT])
    : tf('已手动设为 {0} 人（参与人 {1} 人）', [memberCountOverride.value,crewMembers.value.length])
)
const selectedAreas = ref<string[]>([]), customArea = ref(''), selectedRouteId = ref(''), showRoutePreview = ref(false), previewDate = ref('')
const italianTrip = computed(() => isItaly(proposal.value?.destination || ''))
const focusAreas = computed(() => [...selectedAreas.value, customArea.value.trim()].filter(Boolean))
const planningDestination = computed(() => [proposal.value?.destination || '', ...focusAreas.value].filter(Boolean).join(' · '))
const selectedRoute = computed(() => italianTrip.value ? routeById(selectedRouteId.value) : undefined)
const planningGoals = computed(() => planningContext(goals.value, focusAreas.value, selectedRoute.value, styleConstraints.value))
const tripDayCount = computed(() => Math.max(0, Math.round((Date.parse(proposal.value?.end_date||'')-Date.parse(proposal.value?.start_date||''))/86400000)+1)||0)
const sampleOutline = computed(() => { try { return selectedRoute.value&&proposal.value?.start_date ? routePreview(selectedRoute.value,proposal.value.start_date) : null } catch { return null } })
function toggleArea(name: string) {
  selectedAreas.value = selectedAreas.value.includes(name) ? selectedAreas.value.filter(area=>area!==name) : [...selectedAreas.value,name]
  if (selectedRoute.value && selectedAreas.value.length && !selectedRoute.value.areas.some(area=>selectedAreas.value.includes(area))) selectedRouteId.value=''
  void persistPlanInput()
}
function chooseRoute(route: PlannerRoute) { selectedRouteId.value=route.id; selectedAreas.value=[...new Set([...selectedAreas.value,...route.areas])]; showRoutePreview.value=false; void persistPlanInput(); ElMessage.success(tr('路线与所含地区已作为参考，原有攻略与地点偏好保留')) }
function clearRoute() { selectedRouteId.value=''; showRoutePreview.value=false; void persistPlanInput() }
const paceChoices=[{key:'relaxed',label:'轻松游览',hint:'每天约 3 个地点，留出弹性时间'},{key:'friends',label:'适中节奏',hint:'每天约 4 个地点，兼顾体验'},{key:'intensive',label:'紧凑打卡',hint:'每天约 6 个地点，接受早出晚归'}]
const planningStyles=TRIP_STYLES.map(style=>({...style, label:style.label.replace(/^[^\p{L}\p{N}]+/u,''),desc:style.key==='couple'?'浪漫观景、拍照点、轻松散步':style.key==='friends'?'结伴游览、户外体验、灵活接驳':style.desc}))
const selectedStyle = computed(() => planningStyles.find((s) => s.key === styleKey.value) || null)
const stylePayload = computed(() => {
  const st = selectedStyle.value
  return st ? { key: st.key, label: st.label, desc: st.desc, daily_poi_count: st.dailyPoiCount } : null
})

/* ---- 状态 ---- */
const step = ref(0)
let userNavigated = false
const goals = ref('')
const styleKey = ref('')
const stylePrompt = ref('')
const styleFollowups = ref<string[]>([])
const styleConstraints = ref('')
const additionalConstraints=computed({get:()=>plannerFreeNotes(styleConstraints.value),set:(value:string)=>{
  try {styleConstraints.value=replacePlannerFreeNotes(styleConstraints.value,value)} catch(error) {ElMessage.warning(error instanceof Error?error.message:tr('补充条件未保存'))}
}})
const recommendation = ref<RegionRecommendation | null>(null)
const selectedPois = ref<string[]>([])
const plannerReady = ref(false)
const guide = ref<ParsedGuide | null>(null)
const recommendInput = computed<RecommendPayload>(() => ({
  destination: planningDestination.value,
  startDate: proposal.value?.start_date || '',
  endDate: proposal.value?.end_date || '',
  goals: guideRecommendationGoals(planningGoals.value, guide.value?{...guide.value,foods:[]}:null),
  style: stylePayload.value,
  memberCount: memberCount.value,
}))
const recommendEnabled = computed(() => plannerReady.value && (step.value === 2 || step.value === 3)
  && Boolean(recommendInput.value.destination.trim())
  && /^\d{4}-\d{2}-\d{2}$/.test(recommendInput.value.startDate)
  && /^\d{4}-\d{2}-\d{2}$/.test(recommendInput.value.endDate))
const { running: recommending, progress: recommendProgress, elapsed: recommendElapsed,
  error: recommendError, run: runRecommend } = useRegionRecommendation({
  input: recommendInput, enabled: recommendEnabled, recommendation,
  generate: recommendRegionStream, save: () => { void persistPlanInput() },
})
const guideTab = ref<'link' | 'screenshot' | 'text'>('text')
const guideLink = ref('')
const guideText = ref('')
const guideParsing = ref(false)
const guideFailHint = ref('')
const sourceChoices = computed(() => guideChoices(guide.value, selectedRoute.value).filter(item=>item.kind!=='美食'))
function clearGuide() { guide.value = null; void persistPlanInput() }
const screenshots = ref<{ base64: string; mimeType: string }[]>([])
const savingMemberInfo = ref(false)
const interestInput = ref('')
/** 来回信息凭证识别：到达 / 离开 两条上传通道各自独立，互不覆盖 */
const meetParsing = reactive({ arrival: false, departure: false })
const meetHint = reactive({ arrival: '', departure: '' })
const memberInfos = ref<(TripMemberInfo & { nickname: string })[]>([])
const generating = ref(false)
const outline = ref<Outline | null>(null)
const outlineVersion = ref(0)
const outlineSaveState = ref<'idle' | 'saving' | 'saved' | 'failed'>('idle')
const applying = ref(false)
/** 后台生成任务 id（落 localStorage，刷新/切页后据此恢复） */
const genJobId = ref<string | null>(null)
/** 当前阶段的说明文字（只展示阶段，不暴露模型思考过程） */
const genMessage = ref('')
const loadError = ref('')
/** 行程地图当前选中日期（'' = 全部）；与大纲视图双向联动 */
const activeDate = ref('')

const myInfo = reactive({
  arrival_time: '',
  arrival_method: 'other' as TripMemberInfo['arrival_method'],
  arrival_place: '',
  departure_time: '',
  departure_method: 'other' as TripMemberInfo['departure_method'],
  departure_place: '',
  interests: [] as string[],
  notes: '',
})

const dayTrip = computed(() => tripDayCount.value === 1)
const journey = reactive(emptyJourney(dayTrip.value))
const hasTransportDetails = computed(() => Boolean(myInfo.arrival_time || myInfo.arrival_place || myInfo.departure_time || myInfo.departure_place))
let memberInfoSnapshot = ''
const memberDraft = () => JSON.stringify({ myInfo, journey })
function memberJourneySummary(member: TripMemberInfo): string {
  const parsed = readJourneyNotes(member.notes, dayTrip.value)
  return journeySummary(parsed.journey, dayTrip.value) || [member.arrival_time && tf('抵达 {0}', [member.arrival_time]), member.departure_time && tf('离开 {0}', [member.departure_time])].filter(Boolean).join(' · ') || tr('时间待定')
}

/* ---- 住宿信息（一段入住 = 一条；members 为空表示全体成员） ---- */
const lodgings = ref<LodgingStay[]>([])
/** 过滤掉没填名称也没填位置的空行，得到真正要落库/提交的住宿列表 */
const cleanedLodgings = computed(() =>
  lodgings.value.filter((s) => s.name.trim() || s.address.trim())
)
/** Per-row locate state: '' idle, busy, miss (not found). Coordinates live on the stay itself. */
const stayLocateState = ref<Record<number, '' | 'busy' | 'miss'>>({})
async function locateStay(i: number, force = false) {
  const stay = lodgings.value[i]
  if (!stay?.address.trim() || stayLocateState.value[i] === 'busy' || (!force && stayLocated(stay))) return
  const address = stay.address
  stayLocateState.value[i] = 'busy'
  try {
    const point = await locateAddress(address)
    if (lodgings.value[i] !== stay || stay.address !== address) return
    if (point) { stay.lat = point.lat; stay.lon = point.lon; stayLocateState.value[i] = '' }
    else stayLocateState.value[i] = 'miss'
  } catch { stayLocateState.value[i] = 'miss' }
}
/**
 * Places the stay advice is worked back from: the formal itinerary when there is one (by day),
 * otherwise the chosen places, located through the AI recommendation where it has coordinates.
 */
const stayPoints = computed<StopPoint[]>(() => {
  const rows = ((group as unknown as { itinerary?: { proposal_id: number; itinerary_date: string; content: string; category: string; detail?: Record<string, unknown> | null }[] }).itinerary || [])
    .filter(row => row.proposal_id === props.proposalId && row.category !== 'note' && row.category !== 'transport' && row.category !== 'accommodation')
  const located = rows.filter(row => typeof row.detail?.lat === 'number' && typeof row.detail?.lon === 'number')
  if (located.length) return located.map(row => ({ name: row.content, lat: row.detail!.lat as number, lon: row.detail!.lon as number, date: row.itinerary_date }))
  const known = [...(recommendation.value?.spots || []), ...(recommendation.value?.activities || [])]
  return selectedPois.value.flatMap(name => { const poi = known.find(item => item.name === name); return poi && typeof poi.lat === 'number' && typeof poi.lon === 'number' ? [{ name, lat: poi.lat, lon: poi.lon }] : [] })
})
const stayUnresolved = computed(() => stayPoints.value.some(point => point.date) ? [] : selectedPois.value.filter(name => !stayPoints.value.some(point => point.name === name)))
async function useAdvisedStay(stay: { name: string; address: string; check_in: string; check_out: string; notes: string }) {
  const empty = lodgings.value.findIndex(row => !row.address.trim() && !row.name.trim())
  const row = { name: stay.name, address: stay.address, check_in: stay.check_in, check_out: stay.check_out, members: [], notes: stay.notes.slice(0, 300), lat: null, lon: null }
  if (empty >= 0) lodgings.value.splice(empty, 1, row); else lodgings.value.push(row)
  await nextTick()
  await locateStay(empty >= 0 ? empty : lodgings.value.length - 1, true)
}
function addLodging() {
  lodgings.value.push({ name: '', address: '', check_in: '', check_out: '', members: [], notes: '', lat: null, lon: null })
}
function removeLodging(i: number) {
  lodgings.value.splice(i, 1)
  stayLocateState.value = {}
}
function toggleLodgingMember(stay: LodgingStay, nickname: string) {
  const i = stay.members.indexOf(nickname)
  if (i >= 0) stay.members.splice(i, 1)
  else stay.members.push(nickname)
}
/** 酒店预订截图识别中 / 最近一次识别回填的摘要 */
const lodgingParsing = ref(false)
const lodgingHint = ref('')
/**
 * 住宿信息凭证识别：传「酒店预订确认页 / 订单截图」→
 * 取酒店名、地址、入住/退房日期（房型与订单号进备注）。
 * 识别结果只回填表单，仍需用户核对；进入下一步或点生成时才落库。
 */
async function onLodgingVoucher(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (file.size > MAX_SHOT) {
    ElMessage.warning(tr('图片超过 2MB，请压缩后上传'))
    return
  }
  lodgingParsing.value = true
  lodgingHint.value = ''
  try {
    const result = await parseBookingVoucher({
      type: 'hotel',
      source_type: 'screenshot',
      screenshots: [{ base64: await fileToBase64(file), mimeType: file.type }],
    })
    if (!result.success) {
      ElMessage.warning(result.fallback_hint)
      return
    }
    const b = result.booking
    const d = (b.detail || {}) as Record<string, string>
    const stay: LodgingStay = {
      name: d.hotel_name || b.title?.split(' · ')[0] || '',
      address: d.address || b.location || '',
      check_in: (d.check_in || b.start_time || '').slice(0, 10),
      check_out: (d.check_out || b.end_time || '').slice(0, 10),
      members: [],
      notes: [d.room_type, d.booking_ref ? tf('订单号 {0}', [d.booking_ref]) : ''].filter(Boolean).join(' · '),
      lat: null,
      lon: null,
    }
    // 已有空行则回填空行，否则追加一段
    const emptyIdx = lodgings.value.findIndex((s) => !s.name.trim() && !s.address.trim())
    if (emptyIdx >= 0) lodgings.value[emptyIdx] = stay
    else lodgings.value.push(stay)
    void locateStay(emptyIdx >= 0 ? emptyIdx : lodgings.value.length - 1)
    lodgingHint.value = [stay.name, stay.check_in && stay.check_out ? `${stay.check_in} ~ ${stay.check_out}` : '']
      .filter(Boolean)
      .join(' · ')
    ElMessage.success(tr('识别成功，请核对住宿信息'))
  } catch (err: any) {
    ElMessage.error(err?.message || tr('识别失败'))
  } finally {
    lodgingParsing.value = false
  }
}

const MAX_SHOT = 2 * 1024 * 1024

/**
 * 长文本按句切条。
 * LLM 习惯把多个要点塞进一段（气候/提醒尤甚），整段平铺会糊成一团；
 * 这里按换行、分号、句号等自然断句切开，并清掉行首的 markdown 符号。
 */
function splitTips(text: string): string[] {
  return String(text || '')
    .split(/[\n\r；;。！？!?]+/)
    .map((s) => s.replace(/^[\s\-•*·、,，]+/, '').trim())
    .filter(Boolean)
}

const climateTips = computed(() => splitTips(recommendation.value?.climate_tip || ''))
const warningTips = computed(() =>
  (recommendation.value?.warnings || []).flatMap((w) => splitTips(w))
)

const regionGroups = computed(() => {
  const r = recommendation.value
  if (!r) return []
  return [
    { title: '景点', items: r.spots },
    { title: '活动 / 体验', items: r.activities },
  ]
})

/* ---- 行程地图（大纲 → 带坐标的每日地点 + 站间出行方式） ---- */
const mapDays = computed<MapDay[]>(() => {
  const o = outline.value
  if (!o) return []
  return o.days.map((day) => {
    const segments = alignSegments(
      day.places.map((p) => p.name),
      day.transport?.segments
    )
    const located = day.places
      .map((place, index) => ({ place, index }))
      .filter(
        (it) => typeof it.place.lat === 'number' && typeof it.place.lon === 'number'
      )
    return {
      date: day.date,
      theme: day.theme,
      items: located.map((it, k) => {
        const next = located[k + 1]
        const contiguous = Boolean(next) && next.index === it.index + 1
        return {
          name: it.place.name,
          lat: it.place.lat as number,
          lon: it.place.lon as number,
          category: it.place.category || 'attraction',
          description: it.place.description,
          search_query: it.place.search_query,
          visit_duration: it.place.visit_duration,
          tips: it.place.tips,
          image_url: it.place.image_url,
          mountain_trail_id: it.place.mountain_trail_id ?? null,
          transport_to_next: contiguous ? segments[it.index] ?? null : null,
        }
      }),
    }
  })
})

const mapPointCount = computed(() => mapDays.value.reduce((n, d) => n + d.items.length, 0))

function onSelectOutlineDay(date: string) {
  activeDate.value = activeDate.value === date ? '' : date
}

/** 地图上调整当天顺序：同步重排 places 与交通路段，并保存为新版本 */
async function onMovePlace(payload: { date: string; direction: -1 | 1; name: string }) {
  const o = outline.value
  if (!o) return
  const day = o.days.find((d) => d.date === payload.date)
  if (!day) return
  const i = day.places.findIndex((p) => p.name === payload.name)
  if (i < 0) return
  const j = i + payload.direction
  if (j < 0 || j >= day.places.length) return
  swapPlacesKeepingTransport(day, i, j)
  await persistOutline(o)
  ElMessage.success(tr('已调整顺序并保存'))
}

/* ---- 步骤导航 ---- */
async function goStep(i: number) {
  if (i < 0 || i >= STEPS.length || savingMemberInfo.value) return
  if (plannerReady.value && step.value === 4 && memberDraft() !== memberInfoSnapshot && !await saveMyInfo(true)) return
  userNavigated = true
  if (plannerReady.value && !await persistPlanInput()) return
  step.value = i
}
async function next() {
  if (step.value === 0) void loadStyle()
  await goStep(VISUAL_STEPS[Math.min(VISUAL_STEPS.length-1,visualStep.value+1)].start)
}

/* ---- 落库 & 载入 ---- */
let planInputQueue: Promise<boolean> = Promise.resolve(true)
async function persistPlanInput(): Promise<boolean> {
  if(saveTimer) { clearTimeout(saveTimer);saveTimer=undefined }
  if(!plannerReady.value) return false
  planInputQueue = planInputQueue.catch(() => false).then(async () => {
    if(runtime.auth.uid!==uid) return false
    planSaveState.value='saving'
    const style={ ...savedStyle.value, ...stylePayload.value, planner:{...record(savedStyle.value.planner), areas:[...selectedAreas.value],customArea:customArea.value,routeId:selectedRouteId.value,constraints:styleConstraints.value,memberCount:memberCountOverride.value} }
    try {
      const row=await agentStore.savePlanInput(props.proposalId,goals.value,guide.value,{
        style,recommendation:recommendation.value,selectedPois:[...selectedPois.value],
        memberCount:memberCountOverride.value,lodging:cleanedLodgings.value,
      },savedInput)
      savedStyle.value=style
      savedInput=row || {...savedInput,proposal_id:props.proposalId,goals:goals.value,guide:guide.value,style}
      planSaveState.value='saved'
      return true
    } catch(error:unknown) {
      planSaveState.value='failed'
      ElMessage.warning(tf('规划输入未保存（{0}）',[error instanceof Error?error.message:'网络异常']))
      return false
    }
  })
  return planInputQueue
}
watch(()=>JSON.stringify({goals:goals.value,style:styleKey.value,constraints:styleConstraints.value,area:customArea.value,lodging:lodgings.value,count:memberCountOverride.value}),()=>{
  if(!plannerReady.value || syncingAssistant) return
  planSaveState.value='idle'
  if(saveTimer) clearTimeout(saveTimer)
  saveTimer=setTimeout(()=>{void persistPlanInput()},600)
},{flush:'sync'})

/* ---- 出行人数（默认取群成员数，可手动覆盖并落库，群内共享） ---- */

/** 输入框失焦/回车：把非法值（空/0/超限）拉回合法区间再固化 */
function normalizeMemberCount(e: Event) {
  const raw = Number((e.target as HTMLInputElement).value)
  changeMemberCount(Number.isFinite(raw) && raw > 0 ? raw : crewMembers.value.length || MIN_MEMBER_COUNT)
}

function changeMemberCount(next: number) {
  const n = Math.min(
    MAX_MEMBER_COUNT,
    Math.max(MIN_MEMBER_COUNT, Math.round(next) || MIN_MEMBER_COUNT)
  )
  // 改回参与人数时清空覆盖值，回到「自动」语义
  const value = n === crewMembers.value.length ? null : n
  const changed = value !== memberCountOverride.value
  memberCountOverride.value = value
  memberCountInput.value = n
  if (changed) void persistPlanInput()
}

async function init() {
  const errors: string[] = []
  // 参与人已由父级传入时无需再拉群成员（个人提案本来就没有群）
  if (!props.members && props.groupId) {
    try {
      await group.loadMembers(props.groupId)
    } catch {
      errors.push('群成员名单')
    }
  }
  if (!group.proposals.some((p) => p.id === props.proposalId)) {
    try {
      await group.loadProposalContext(props.proposalId)
    } catch {
      errors.push('提案')
    }
  }
  Object.assign(journey, emptyJourney(dayTrip.value))
  await refreshMemberInfos(true)
  memberInfoSnapshot = memberDraft()
  try {
    const input = await agentStore.loadPlanInput(props.proposalId)
    if (input) {
      savedInput=input
      savedStyle.value=record(input.style)
      planSaveState.value='saved'
      goals.value = input.goals || ''
      guide.value = (input.guide as ParsedGuide) || null
      if ((input.style as { key?: string } | null)?.key) {
        styleKey.value = (input.style as { key?: string }).key as string
      }
      const planner = (input.style as { planner?: { areas?: unknown; customArea?: unknown; routeId?: unknown; constraints?: unknown; memberCount?: unknown } } | null)?.planner
      if (planner) {
        selectedAreas.value = Array.isArray(planner.areas) ? planner.areas.filter((area): area is string => typeof area==='string'&&italyAreas.some(item=>item.name===area)) : []
        customArea.value = typeof planner.customArea==='string' ? planner.customArea.slice(0,160) : ''
        selectedRouteId.value = routeById(planner.routeId)?.id || ''
        styleConstraints.value = typeof planner.constraints==='string' ? planner.constraints.slice(0,200) : ''
        if (typeof planner.memberCount==='number' && planner.memberCount>=MIN_MEMBER_COUNT && planner.memberCount<=MAX_MEMBER_COUNT) memberCountOverride.value=Math.round(planner.memberCount)
      }
      recommendation.value = (input.recommendation as RegionRecommendation) || null
      selectedPois.value = Array.isArray(input.selected_pois) ? input.selected_pois : []
      lodgings.value = Array.isArray(input.lodging) ? input.lodging.map(normalizeStay) : []
      // 手动指定过人数才覆盖群成员数（null 表示自动）
      if (planner?.memberCount===undefined && typeof input.member_count === 'number' && input.member_count > 0) {
        memberCountOverride.value = input.member_count
      }
    }
    plannerReady.value = true
  } catch {
    errors.push('规划输入')
  }
  try {
    const row = await agentStore.loadOutline(props.proposalId)
    if (row) {
      outline.value = row.outline
      outlineVersion.value = row.version
      outlineSaveState.value = 'saved'
      if (!userNavigated) step.value = runtime.initialPlannerStep ?? 6
    }
  } catch {
    errors.push('已保存的大纲')
  }
  // 恢复上次未看完的后台生成任务（刷新 / 切页 / 关掉重开）
  await resumeJob()
  if (errors.length) loadError.value = errors.join('、') + '读取失败，可稍后重试'
}

async function refreshMemberInfos(hydrate = false) {
  try {
    const rows = await agentStore.loadMemberInfos(props.proposalId)
    const nickMap = Object.fromEntries(crewMembers.value.map((m) => [m.uid, m.nickname]))
    memberInfos.value = rows.map((r) => ({ ...r, nickname: nickMap[r.user_id] || '旅人' }))
    const mine = rows.find((r) => r.user_id === uid)
    if (mine && hydrate) {
      myInfo.arrival_time = mine.arrival_time
      myInfo.arrival_method = mine.arrival_method
      myInfo.arrival_place = mine.arrival_place
      myInfo.departure_time = mine.departure_time
      myInfo.departure_method = mine.departure_method
      myInfo.departure_place = mine.departure_place
      myInfo.interests = Array.isArray(mine.interests) ? [...mine.interests] : []
      const parsed = readJourneyNotes(mine.notes, dayTrip.value)
      myInfo.notes = parsed.notes
      Object.assign(journey, parsed.journey)
    }
  } catch (e) {
    console.warn('[planner] 来回信息读取失败', e)
  }
}

/* ---- 风格 ---- */
async function loadStyle() {
  if (stylePrompt.value) return
  try {
    const res = await askStyle({
      destination: planningDestination.value,
      goals: planningGoals.value,
      memberCount: memberCount.value,
    })
    stylePrompt.value = res.prompt
    styleFollowups.value = res.followups
  } catch {
    stylePrompt.value = ''
  }
}

/* ---- 地区推荐 ---- */
const extraPlace=ref('')
function addExtraPlace() {const name=extraPlace.value.trim();if(!name)return;if(!selectedPois.value.includes(name))selectedPois.value.push(name);extraPlace.value='';void persistPlanInput()}
function togglePoi(name: string) {
  const i = selectedPois.value.indexOf(name)
  if (i >= 0) selectedPois.value.splice(i, 1)
  else selectedPois.value.push(name)
  void persistPlanInput()
}

/* ---- 攻略 ---- */
function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}
async function onScreenshotsChange(e: Event) {
  const files = (e.target as HTMLInputElement).files
  if (!files) return
  for (const file of Array.from(files)) {
    if (screenshots.value.length >= 4) break
    if (file.size > MAX_SHOT) {
      ElMessage.warning(tf('「{0}」超过 2MB', [file.name]))
      continue
    }
    screenshots.value.push({ base64: await fileToBase64(file), mimeType: file.type })
  }
  ;(e.target as HTMLInputElement).value = ''
}
function handleGuide(result: { success: boolean } & Record<string, any>) {
  if (result.success) {
    guide.value = result.guide as ParsedGuide
    ElMessage.success(tf('解析成功：{0} 景点、{1} 美食', [guide.value.spots.length,guide.value.foods.length]))
    void persistPlanInput()
  } else {
    guideFailHint.value = result.fallback_hint
  }
}
async function parseGuideLink() {
  if (!/^https?:\/\//.test(guideLink.value.trim())) return ElMessage.warning(tr('请输入有效链接'))
  guideParsing.value = true
  guideFailHint.value = ''
  try {
    handleGuide(await parseGuide({ source_type: 'link', url: guideLink.value.trim() }))
  } catch (e: any) {
    guideFailHint.value = e?.message || '解析失败'
  } finally {
    guideParsing.value = false
  }
}
async function parseGuideText() {
  guideParsing.value = true
  guideFailHint.value = ''
  try {
    handleGuide(await parseGuide({ source_type: 'text', text: guideText.value }))
  } catch (e: any) {
    guideFailHint.value = e?.message || '解析失败'
  } finally {
    guideParsing.value = false
  }
}
async function parseGuideScreenshots() {
  if (!screenshots.value.length) return
  guideParsing.value = true
  guideFailHint.value = ''
  try {
    handleGuide(await parseGuide({ source_type: 'screenshot', screenshots: screenshots.value }))
  } catch (e: any) {
    guideFailHint.value = e?.message || '识别失败'
  } finally {
    guideParsing.value = false
  }
}

/* ---- 来回信息 ---- */
/** 凭证识别出的交通方式 → 来回信息方式枚举（凭证解析不支持的归为其它） */
function methodOfBooking(type: string): TripMemberInfo['arrival_method'] {
  const allowed = ['flight', 'train', 'bus', 'car'] as const
  return (allowed as readonly string[]).includes(type)
    ? (type as TripMemberInfo['arrival_method'])
    : 'other'
}

/**
 * 来回信息凭证识别（到达 / 离开分开上传）：
 * - 到达：传「落地航班」截图 → 取落地时刻 + 到达机场；
 * - 离开：传「返程航班」截图 → 取起飞时刻 + 出发机场。
 * 识别结果只回填表单，仍需用户核对后点「保存我的信息」。
 */
async function onMeetVoucher(e: Event, kind: 'arrival' | 'departure') {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (file.size > MAX_SHOT) {
    ElMessage.warning(tr('图片超过 2MB，请压缩后上传'))
    return
  }
  meetParsing[kind] = true
  meetHint[kind] = ''
  try {
    const result = await parseBookingVoucher({
      type: 'flight',
      source_type: 'screenshot',
      screenshots: [{ base64: await fileToBase64(file), mimeType: file.type }],
    })
    if (!result.success) {
      ElMessage.warning(result.fallback_hint)
      return
    }
    const b = result.booking
    const d = (b.detail || {}) as Record<string, string>
    if (kind === 'arrival') {
      myInfo.arrival_time = b.end_time || b.start_time || myInfo.arrival_time
      myInfo.arrival_place = d.arr_airport || b.location || myInfo.arrival_place
      myInfo.arrival_method = methodOfBooking(b.type)
      meetHint.arrival = [d.flight_no, b.end_time, d.arr_airport || b.location]
        .filter(Boolean)
        .join(' · ')
    } else {
      myInfo.departure_time = b.start_time || b.end_time || myInfo.departure_time
      myInfo.departure_place = d.dep_airport || b.location || myInfo.departure_place
      myInfo.departure_method = methodOfBooking(b.type)
      meetHint.departure = [d.flight_no, b.start_time, d.dep_airport || b.location]
        .filter(Boolean)
        .join(' · ')
    }
    ElMessage.success(tr('识别成功，请核对后保存我的信息'))
  } catch (err: any) {
    ElMessage.error(err?.message || tr('识别失败'))
  } finally {
    meetParsing[kind] = false
  }
}

function addInterest() {
  const v = interestInput.value.trim()
  if (v && !myInfo.interests.includes(v)) myInfo.interests.push(v)
  interestInput.value = ''
}
async function saveMyInfo(quiet = false): Promise<boolean> {
  if (savingMemberInfo.value) return false
  savingMemberInfo.value = true
  try {
    const snapshot = memberDraft()
    const payload = { ...myInfo, interests: [...myInfo.interests], notes: writeJourneyNotes(myInfo.notes, journey, dayTrip.value), proposal_id: props.proposalId }
    await agentStore.saveMyMemberInfo(payload)
    memberInfoSnapshot = snapshot
    await refreshMemberInfos()
    if (!quiet) ElMessage.success(tr('来回信息已保存'))
    return true
  } catch (error: unknown) {
    ElMessage.error(error instanceof Error ? error.message : tr('保存失败'))
    return false
  } finally {
    savingMemberInfo.value = false
  }
}

/* ---- 生成 / 微调 ---- */

async function persistOutline(target: Outline) {
  outlineSaveState.value = 'saving'
  try {
    const row = await agentStore.saveOutline(props.proposalId, target, outlineVersion.value)
    outlineVersion.value = row.version
    outlineSaveState.value = 'saved'
  } catch (e: any) {
    outlineSaveState.value = 'failed'
    ElMessage.error(tf('大纲保存失败（{0}）', [e?.message || '网络异常']))
  }
}

function regenerate() {
  stopPolling()
  generating.value = false
  genJobId.value = null
  genMessage.value = ''
  persistJobId(null)
  outline.value = null
  outlineSaveState.value = 'idle'
}

/* ---- 后台生成任务：创建 → 轮询阶段 → 取结果（可离开页面再回来） ---- */

/** 轮询间隔：任务阶段是「天气→规划→图片→坐标」，无需高频 */
const JOB_POLL_MS = 3000
let pollTimer: ReturnType<typeof setInterval> | null = null
/** 连续轮询失败次数（网络抖动时提示重试，但不放弃任务） */
let pollFailures = 0

function jobStorageKey() {
  return `outline-job:${props.proposalId}`
}
function persistJobId(id: string | null) {
  try {
    if (id) localStorage.setItem(jobStorageKey(), id)
    else localStorage.removeItem(jobStorageKey())
  } catch {
    // 隐私模式 / 存储被禁用：忽略，仅影响「刷新后自动恢复」
  }
}
function readStoredJobId(): string | null {
  try {
    return localStorage.getItem(jobStorageKey())
  } catch {
    return null
  }
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

function startPolling() {
  stopPolling()
  pollFailures = 0
  pollTimer = setInterval(() => void pollJob(), JOB_POLL_MS)
}

/** 清理生成态（不改变任务本身） */
function clearGenerateState() {
  stopPolling()
  generating.value = false
  genJobId.value = null
  genMessage.value = ''
  persistJobId(null)
}

async function pollJob() {
  const id = genJobId.value
  if (!id) {
    stopPolling()
    return
  }
  try {
    const job = await getOutlineJob(id)
    pollFailures = 0
    if (!job) {
      clearGenerateState()
      ElMessage.error(tr('生成任务已过期，请重新生成'))
      return
    }
    genMessage.value = job.message || 'AI 正在规划…'
    if (job.status === 'running') return

    clearGenerateState()
    if (job.status === 'done' && job.outline) {
      outline.value = job.outline
      await persistOutline(job.outline)
      ElMessage.success(tr('行程已生成并保存，可继续微调'))
      return
    }
    if (job.status === 'cancelled') {
      ElMessage.info(tr('已取消生成'))
      return
    }
    ElMessage.error(job.error || tr('生成失败，请重试'))
  } catch (e: any) {
    // 任务不存在（服务端已清理）：按终态处理
    if (e instanceof AgentApiError && (e.code === 'not_found' || e.httpStatus === 404)) {
      clearGenerateState()
      ElMessage.error(tr('生成任务已过期，请重新生成'))
      return
    }
    // 网络抖动：保留任务继续轮询，不做「超时失败」判定
    pollFailures += 1
    if (pollFailures >= 3) genMessage.value = '网络异常，正在重试（生成仍在后台进行）…'
    console.warn('[planner] 生成进度查询失败', e)
  }
}

async function generate() {
  if (generating.value) return
  generating.value = true
  genMessage.value = '正在准备…'
  try {
    // Save the visible personal draft before reading member constraints for generation.
    if(!await persistPlanInput()) throw new Error(tr('请先重试保存规划条件，再生成行程'))
    if (memberDraft() !== memberInfoSnapshot && !await saveMyInfo(true)) throw new Error(tr('请先保存来回信息，再生成行程'))
    await refreshMemberInfos()

    const job = await startOutlineJob({
      proposalId: props.proposalId,
      destination: proposal.value?.destination.trim() || '',
      startDate: proposal.value?.start_date || '',
      endDate: proposal.value?.end_date || '',
      goals: [planningGoals.value, '规划范围：聚焦景点、接驳交通和酒店。餐饮只给用餐区域和当地特色提示，不推荐具体餐厅，不生成用餐时间或餐厅行程节点。来回规划：使用成员备注中的出发地点和结束安排衔接路线；出发地点不等于抵达目的地的车站。没有具体时间或票据也可以生成，不编造班次。一日游且选择返回出发地时安排当天往返。攻略作为参考，未勾选的内容不是必须全部安排，优先满足想去清单。'].filter(Boolean).join('\n\n'),
      guide: guide.value,
      style: stylePayload.value,
      selectedPois: selectedPois.value,
      lodging: cleanedLodgings.value,
      members: memberInfos.value.map((m) => ({
        name: m.user_id === uid ? tf('{0}（我）', [m.nickname]) : m.nickname,
        arrival_time: m.arrival_time,
        arrival_method: m.arrival_method,
        arrival_place: m.arrival_place,
        departure_time: m.departure_time,
        departure_method: m.departure_method,
        departure_place: m.departure_place,
        interests: m.interests,
        notes: journeyGenerationNotes(m.notes, dayTrip.value),
      })),
    })
    genJobId.value = job.id
    persistJobId(job.id)
    genMessage.value = job.message || '正在准备…'
    startPolling()
  } catch (e: any) {
    clearGenerateState()
    ElMessage.error(e?.message || tr('生成任务创建失败'))
  }
}

async function cancelGenerate() {
  const id = genJobId.value
  if (!id) {
    clearGenerateState()
    return
  }
  genMessage.value = '正在取消…'
  try {
    const job = await cancelOutlineJob(id)
    if (job && job.status !== 'running') {
      clearGenerateState()
      ElMessage.info(tr('已取消生成'))
      return
    }
  } catch (e) {
    console.warn('[planner] 取消生成失败', e)
  }
  // 服务端还在收尾：保留轮询，等终态后由 pollJob 统一收尾提示
}

/** 挂载/回到页面时恢复未完成的生成任务（刷新、切页、关掉重开都不丢） */
async function resumeJob() {
  let id = readStoredJobId()
  let job: OutlineJob | null = null
  try {
    if (id) job = await getOutlineJob(id)
    // 本地记录丢失（换设备 / 清缓存）时，向服务端要该提案最近一次任务
    if (!job) job = await findLatestOutlineJob(props.proposalId)
  } catch (e) {
    console.warn('[planner] 生成任务恢复失败', e)
    return
  }
  if (!job) {
    if (id) persistJobId(null)
    return
  }
  if (job.status === 'running') {
    genJobId.value = job.id
    persistJobId(job.id)
    generating.value = true
    genMessage.value = job.message || 'AI 正在规划…'
    if (!userNavigated) step.value = runtime.initialPlannerStep ?? 6
    startPolling()
    return
  }
  // 已生成完成但前端还没落库（上次生成完直接关掉了页面）
  if (job.status === 'done' && job.outline && !outline.value) {
    outline.value = job.outline
    if (!userNavigated) step.value = runtime.initialPlannerStep ?? 6
    await persistOutline(job.outline)
    persistJobId(null)
    ElMessage.success(tr('上次的行程生成已完成，已为你保存'))
    return
  }
  // 本机确实在等这个任务，但结果已中断/被取消：明确告知，避免用户干等
  if (id && (job.status === 'error' || job.status === 'cancelled')) {
    ElMessage.warning(
      job.status === 'cancelled' ? tr('上次的生成已取消') : job.error || tr('上次的生成未完成，请重新生成')
    )
  }
  persistJobId(null)
}

async function applyOutline() {
  if (!outline.value) return
  applying.value = true
  try {
    await agentStore.applyOutlineToItinerary(props.proposalId, outline.value)
    if (outlineVersion.value) await agentStore.setOutlineStatus(props.proposalId, outlineVersion.value, 'published').catch(() => undefined)
    ElMessage.success(tr('已应用到正式行程'))
    emit('done')
  } catch (e: any) {
    ElMessage.error(e?.message || tr('应用失败'))
  } finally {
    applying.value = false
  }
}

// Only approved, typed actions can update this local draft. Other unsaved fields stay intact.
const assistantRoute = useRoute()
watch(() => assistantRoute.query.plannerStep, value => {
  const index = STEPS.findIndex(item => item.key === value)
  if (index >= 0) { userNavigated = true; step.value = index }
}, { immediate: true })
let assistantInitialization: Promise<void> = Promise.resolve()
const unregisterAssistantPage = registerAssistantPage(props.proposalId, {
  draft: () => ({ goals:goals.value, areas:selectedAreas.value, customArea:customArea.value, constraints:styleConstraints.value, memberCount:memberCount.value, participantCount:crewMembers.value.length, myInfo:{ ...myInfo }, journey:{ ...journey }, lodging:lodgings.value }),
  settle: async () => { await assistantInitialization; if(saveTimer && !await persistPlanInput()) throw new Error(tr('请先重试保存当前规划条件')); await planInputQueue; if(planSaveState.value==='failed') throw new Error(tr('请先重试保存当前规划条件')) },
  syncOutline: (row) => { outline.value = row.outline; outlineVersion.value = row.version; outlineSaveState.value = 'saved' },
  sync: (action,row) => {
    syncingAssistant=true
    if(saveTimer) {clearTimeout(saveTimer);saveTimer=undefined}
    if (action.type === 'update_plan') {
      savedInput={...savedInput,...row} as import('@/stores/agent').TripPlanInput
      savedStyle.value=record(row.style)
      planSaveState.value='saved'
      if (action.patch.goals !== undefined) goals.value = action.patch.goals
      if (action.patch.areas !== undefined) selectedAreas.value = [...action.patch.areas]
      if (action.patch.customArea !== undefined) customArea.value = action.patch.customArea
      if (action.patch.constraints !== undefined) styleConstraints.value = action.patch.constraints
      if (action.patch.memberCount !== undefined) memberCountOverride.value = action.patch.memberCount
    } else if (action.type === 'update_lodging') {
      savedInput={...savedInput,...row} as import('@/stores/agent').TripPlanInput
      lodgings.value = Array.isArray(row.lodging) ? row.lodging.map(normalizeStay) : []
      stayLocateState.value = {}
      planSaveState.value='saved'
    } else if (action.type === 'update_my_info') {
      Object.assign(myInfo, action.patch)
      if (action.patch.notes !== undefined) {
        const parsed = readJourneyNotes(action.patch.notes, dayTrip.value)
        myInfo.notes = parsed.notes
        // Assistant note edits must not clear the visible travel draft.
      }
      memberInfoSnapshot=memberDraft()
    }
    syncingAssistant=false
  },
})
onMounted(() => { assistantInitialization = init() })
onUnmounted(unregisterAssistantPage)
// 离开页面只停止轮询：生成任务在服务端后台继续，回来时由 resumeJob 接上
onUnmounted(() => {
  if(saveTimer) {clearTimeout(saveTimer);void persistPlanInput()}
  stopPolling()
})
</script>

<style scoped>
.tp-extra-place>div{display:flex;gap:8px}.tp-extra-place input{min-width:0;flex:1}.tp-food-note{font-size:12px;color:#5c677b;padding:12px 0}.tp-food-note summary{cursor:pointer}.tp-food-note p{line-height:1.8}
.tp-pace-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.tp-pace-grid button{padding:16px 12px;border:1px solid #dfdfd8;background:#fffdf8;border-radius:8px;text-align:left;color:#16284b;cursor:pointer;font:inherit}.tp-pace-grid button[aria-pressed=true]{background:#e9edf3;border-color:#16284b}.tp-pace-grid strong{font-size:13px;display:block}.tp-pace-grid small{display:block;margin-top:9px;font-size:11px;color:#5c677b;line-height:1.8}.tp-more-styles{font-size:12px;margin:12px 0}.tp-more-styles>summary{cursor:pointer;padding:8px 0}.tp-more-styles :deep(.style-picker){margin-top:12px}

.tp-save-status{display:flex;justify-content:space-between;gap:12px;font-size:12px;color:#527260;margin:12px 0 24px}.tp-save-status.failed{color:#a04e37}.tp-save-status button{font:inherit;border:0;background:none;text-decoration:underline;color:inherit;cursor:pointer}
.tp-question{margin:0 0 24px;padding:0;border:0;min-width:0}.tp-question legend{font-weight:600;font-size:14px;margin-bottom:12px}.tp-choice-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.tp-choice-grid button,.tp-substeps button{padding:13px 16px;min-height:44px;border:1px solid #dfdfd8;border-radius:8px;background:#fffdf8;color:#16284b;font:inherit;font-size:13px;text-align:left;cursor:pointer}.tp-choice-grid button[aria-pressed=true]{border-color:#c79235;background:#f7eedb;box-shadow:inset 0 0 0 1px #c79235}.tp-substeps{display:flex;gap:8px;margin:0 0 20px}.tp-substeps button[aria-pressed=true]{background:#16284b;color:#fff}.tp-choice-grid button:focus-visible,.tp-substeps button:focus-visible{outline:2px solid #c79235;outline-offset:3px}
.tp .tp-steps{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}.tp .tp-step{padding:12px 7px;justify-content:center;gap:6px;min-width:0;font-size:12px}.tp .tp-step-label{white-space:normal}.tp .tp-editorial-heading{padding:18px 0 10px}.tp .tp-editorial-heading h2{font-size:25px}.tp .tp-head{flex-wrap:wrap;padding-bottom:12px}.tp .tp-foot{position:relative;bottom:auto;background:#faf8f1;z-index:5;padding:16px 0;border-top:1px solid #dfdfd8}
@media(max-width:700px){.tp .tp-step{flex-direction:column;padding:10px 3px;font-size:10px}.tp .tp-step-num{width:24px;height:24px;font-size:12px}.tp .tp-range{font-size:12px}.tp .tp-editorial-heading h2{font-size:22px}.tp .tp-head{gap:8px}.tp .tp-foot{bottom:0;padding-bottom:max(14px,env(safe-area-inset-bottom))}}

.tp-journey-main { max-width: 720px; padding: 12px 0 24px; }
.tp-transport-details { border-top: 1px solid var(--border, #DFDFD8); padding: 20px 0; }
.tp-transport-details > summary { cursor: pointer; color: var(--navy, #16284B); font-weight: 700; }
.tp-destination-guide { margin: 24px 0; padding: 24px 0; border-top: 1px solid var(--tt-border); border-bottom: 1px solid var(--tt-border); }
.tp-guide-category { margin: 26px 0; }
.tp-guide-category h4 { margin: 0 0 14px; color: var(--tt-accent-ink); font-size: 13px; }
.tp-guide-entry { display: grid; grid-template-columns: minmax(160px, .7fr) minmax(0, 1.3fr); gap: 24px; padding: 18px 0; border-top: 1px solid var(--tt-border); }
.tp-guide-entry h5 { margin: 0 0 8px; font-size: 16px; color: var(--tt-primary); line-height: 1.7; }
.tp-guide-entry small { font-size: 11px; color: var(--tt-text-secondary); }
.tp-guide-entry p, .tp-guide-notes { margin: 0; color: var(--tt-text-secondary); font-size: 12px; line-height: 1.9; }
@media(max-width:650px) { .tp-guide-entry { grid-template-columns: 1fr; gap: 12px; } }
.tp-guide-reading { padding: 20px 0; }
.tp-source-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 12px; margin: 16px 0 28px; }
.tp-source-choice { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; text-align: left; padding: 20px; background: var(--tt-surface, #FFFDF8); border: 1px solid var(--tt-border, #DFDFD8); border-radius: 8px; color: var(--tt-primary, #16284B); font: inherit; cursor: pointer; }
.tp-source-choice[aria-pressed="true"] { border-color: var(--tt-accent, #C79235); background: var(--tt-accent-light, #F7EEDB); }
.tp-source-choice small { color: var(--tt-text-secondary, #5C677B); }
.tp-source-choice strong { font-size: 18px; }
.tp-source-choice span { line-height: 1.7; color: var(--tt-text-secondary, #5C677B); }
.tp-source-choice:focus-visible { outline: 2px solid #16284B; outline-offset: 3px; }

.tp {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
/* 顶部 */
.tp-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.tp-ai-badge {
  background: var(--tt-accent-light);
  color: var(--tt-accent-ink);
  font-size: 12px;
  font-weight: 700;
  border-radius: 5px;
  padding: 4px 12px;
}
.tp-dest {
  font-size: 16px;
  font-weight: 800;
}
.tp-range {
  font-size: 13px;
  color: var(--tt-text-secondary, #717171);
}
/* 步骤胶囊 */
.tp-steps {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}
.tp-step {
  display: flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--tt-border, #ebe3e0);
  background: var(--tt-surface, #fff);
  border-radius: 9999px;
  padding: 5px 12px;
  font-size: 12px;
  color: var(--tt-text-secondary, #717171);
  cursor: pointer;
  transition: all 0.15s;
}
.tp-step.active {
  border-color: var(--tt-primary);
  color: var(--tt-primary);
  background: var(--tt-primary-soft, rgba(255, 56, 92, 0.08));
  font-weight: 700;
}
.tp-step.done {
  border-color: var(--tt-success, #008a05);
  color: var(--tt-success, #008a05);
}
.tp-step-num {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--tt-surface-hover, #f2f0ee);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
}
.tp-step.active .tp-step-num {
  background: var(--tt-primary);
  color: #fff;
}
.tp-step.done .tp-step-num {
  background: var(--tt-success, #008a05);
  color: #fff;
}
/* 内容 */
.tp-body {
  min-height: 300px;
}
.tp-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.tp-ai-card {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  font-size: 13px;
  line-height: 1.6;
  color: var(--tt-ink-soft, #3f3f3f);
  background: var(--tt-primary-soft, rgba(255, 56, 92, 0.08));
  border-left: 3px solid var(--tt-primary);
  border-radius: 10px;
  padding: 10px 14px;
}
.tp-ai-card-lg {
  font-size: 14px;
  font-weight: 600;
}
.tp-ai-icon {
  flex-shrink: 0;
}
/* 表单元素（自定义皮肤） */
.tp-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--tt-text-secondary, #717171);
  margin-bottom: -6px;
}
.tp-input,
.tp-textarea {
  width: 100%;
  border: 1.5px solid var(--tt-border, #ebe3e0);
  border-radius: 12px;
  padding: 10px 12px;
  font-size: 14px;
  font-family: inherit;
  color: var(--tt-ink, #222);
  background: var(--tt-surface, #fff);
  outline: none;
  transition: border-color 0.15s;
  box-sizing: border-box;
}
.tp-input:focus,
.tp-textarea:focus {
  border-color: var(--tt-primary);
}
.tp-textarea {
  resize: vertical;
  line-height: 1.6;
}
.tp-info-row {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.tp-info-chip {
  font-size: 12px;
  background: var(--tt-surface-hover, #f2f0ee);
  border-radius: 9999px;
  padding: 5px 12px;
  color: var(--tt-text-secondary, #717171);
}
.tp-info-chip.ok {
  background: var(--tt-success-bg, #e8f5e9);
  color: var(--tt-success, #008a05);
}
/* 可编辑的人数 chip：− 数字 + ，紧凑对齐 */
.tp-info-chip-edit {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px 8px 2px 10px;
}
.tp-count-btn {
  width: 18px;
  height: 18px;
  border: none;
  border-radius: 50%;
  background: var(--tt-surface, #fff);
  color: var(--tt-text-secondary, #717171);
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.tp-count-btn:hover:not(:disabled) {
  background: var(--tt-primary-soft, #eef4ff);
  color: var(--tt-primary);
}
.tp-count-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.tp-count-input {
  width: 34px;
  border: none;
  background: transparent;
  text-align: center;
  font-size: 12px;
  font-weight: 600;
  color: inherit;
  padding: 0;
  -moz-appearance: textfield;
  appearance: textfield;
}
.tp-count-input:focus {
  outline: none;
}
/* 隐藏原生数字箭头：已有 − / + 按钮，避免重复 */
.tp-count-input::-webkit-outer-spin-button,
.tp-count-input::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
/* 按钮 */
.tp-btn {
  border: 1.5px solid var(--tt-border, #ebe3e0);
  background: var(--tt-surface, #fff);
  color: var(--tt-ink, #222);
  border-radius: 12px;
  padding: 9px 16px;
  font-size: 13px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  transition: all 0.15s;
  align-self: flex-start;
}
.tp-btn:hover:not(:disabled) {
  border-color: var(--tt-border-strong, #ddd5d0);
}
.tp-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.tp-btn-primary {
  background: var(--tt-primary);
  border-color: var(--tt-primary);
  color: #fff;
}
.tp-btn-primary:hover:not(:disabled) {
  background: var(--tt-primary-hover, var(--tt-primary-hover));
}
.tp-btn-xl {
  width: 100%;
  padding: 14px;
  font-size: 15px;
  justify-content: center;
  text-align: center;
}
.tp-link {
  border: none;
  background: none;
  color: var(--tt-primary);
  font-size: 12px;
  cursor: pointer;
  padding: 0;
}
.tp-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.tp-progress {
  font-size: 12px;
  color: var(--tt-text-secondary, #717171);
}
.tp-muted {
  font-size: 12px;
  color: var(--tt-text-muted, #b0b0b0);
}
.tp-warn {
  font-size: 12px;
  color: var(--tt-warning, #b85200);
  background: var(--tt-warning-bg, #fff3e0);
  border-radius: 8px;
  padding: 8px 12px;
}
/* 风格追问 */
.tp-followups {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.tp-followup {
  font-size: 12px;
  color: var(--tt-text-secondary, #717171);
  background: var(--tt-surface-hover, #f2f0ee);
  border-radius: 9999px;
  padding: 4px 10px;
}
/* 推荐 */
.tp-region {
  border: 1px solid var(--tt-border-light, #f5f0ee);
  border-radius: 14px;
  padding: 14px;
}
.tp-region-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}
.tp-region-dest {
  font-weight: 700;
}
/* 最佳季节：独立浅底条 */
.tp-region-note {
  display: flex;
  gap: 6px;
  align-items: flex-start;
  font-size: 12px;
  line-height: 1.6;
  color: var(--tt-text-secondary, #717171);
  background: var(--tt-surface-soft, #f7f7f7);
  border-radius: 10px;
  padding: 8px 10px;
  margin-bottom: 8px;
}
.tp-region-note-icon {
  flex: 0 0 auto;
}
/* 气候 / 提醒：分块 + 逐条，避免整段堆在一起 */
.tp-region-notice {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 6px;
}
.tp-notice-block + .tp-notice-block {
  border-top: 1px dashed var(--tt-border-light, #f0eae7);
  padding-top: 10px;
}
.tp-notice-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tp-notice-list li {
  display: flex;
  gap: 7px;
  align-items: flex-start;
  font-size: 12px;
  line-height: 1.65;
  color: var(--tt-text-secondary, #717171);
}
.tp-notice-dot {
  flex: 0 0 auto;
  width: 5px;
  height: 5px;
  margin-top: 6px;
  border-radius: 50%;
  background: var(--tt-primary, #ff7a45);
  opacity: 0.5;
}
.tp-notice-list li.kind-warn {
  color: var(--tt-warning, #a15c1b);
}
.tp-notice-list li.kind-warn .tp-notice-dot {
  background: var(--tt-warning, #e8a33d);
  opacity: 0.9;
}
.tp-region-group {
  margin-top: 10px;
}
.tp-region-title {
  font-size: 13px;
  font-weight: 600;
  margin-bottom: 6px;
}
.tp-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.tp-chips-static {
  color: var(--tt-text-secondary, #717171);
  font-size: 12px;
}
.tp-chips-static em {
  font-style: normal;
  color: var(--tt-text-muted, #b0b0b0);
}
.tp-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1.5px solid var(--tt-border, #ebe3e0);
  background: var(--tt-surface, #fff);
  border-radius: 9999px;
  padding: 5px 12px;
  font-size: 12px;
  cursor: pointer;
  transition: all 0.15s;
  font-family: inherit;
  color: var(--tt-ink, #222);
}
.tp-chip.on {
  border-color: var(--tt-primary);
  background: var(--tt-primary-soft, rgba(255, 56, 92, 0.08));
  color: var(--tt-primary);
  font-weight: 600;
}
.tp-chip-check {
  font-size: 10px;
}
/* 攻略 tabs */
.tp-tabs {
  display: flex;
  gap: 6px;
}
.tp-tab {
  border: 1px solid var(--tt-border, #ebe3e0);
  background: var(--tt-surface, #fff);
  border-radius: 10px;
  padding: 6px 14px;
  font-size: 13px;
  cursor: pointer;
  font-family: inherit;
  color: var(--tt-text-secondary, #717171);
}
.tp-tab.on {
  border-color: var(--tt-primary);
  color: var(--tt-primary);
  background: var(--tt-primary-soft, rgba(255, 56, 92, 0.08));
  font-weight: 600;
}
.tp-tab-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.tp-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.tp-shots {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
}
.tp-shot {
  position: relative;
  width: 84px;
  height: 106px;
  border-radius: 10px;
  overflow: hidden;
  border: 1px solid var(--tt-border-light, #f5f0ee);
}
.tp-shot img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.tp-shot-del {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: none;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 11px;
  cursor: pointer;
}
.tp-shot-add {
  width: 84px;
  height: 106px;
  border: 1.5px dashed var(--tt-border, #ccc);
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  color: var(--tt-text-muted, #b0b0b0);
  font-size: 12px;
  text-align: center;
}
.tp-guide-result {
  border: 1px solid var(--tt-border-light, #f5f0ee);
  border-radius: 12px;
  padding: 12px;
}
.tp-guide-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
  font-weight: 700;
  font-size: 13px;
}
/* 来回信息 */
.tp-grid2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}
.tp-meet-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  border: 1.5px solid var(--tt-border, #ebe3e0);
  border-radius: 14px;
  padding: 12px 14px;
  background: var(--tt-surface, #fff);
}
.tp-meet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.tp-meet-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--tt-ink, #222);
}
.tp-upload {
  display: inline-flex;
  align-items: center;
  border: 1.5px dashed var(--tt-border, #ebe3e0);
  border-radius: 10px;
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 600;
  color: var(--tt-primary);
  background: var(--tt-primary-soft, rgba(255, 56, 92, 0.06));
  cursor: pointer;
  transition: all 0.15s;
}
.tp-upload:hover {
  border-color: var(--tt-primary);
}
.tp-upload.busy {
  opacity: 0.6;
  cursor: progress;
}
.tp-upload-hint {
  font-size: 12px;
  color: var(--tt-success, #008a05);
  background: var(--tt-success-bg, #e8f5e9);
  border-radius: 8px;
  padding: 6px 10px;
}
.tp-tag-input {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  border: 1.5px solid var(--tt-border, #ebe3e0);
  border-radius: 12px;
  padding: 8px 12px;
  min-height: 44px;
}
.tp-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: var(--tt-primary-soft, rgba(255, 56, 92, 0.08));
  color: var(--tt-primary);
  border-radius: 9999px;
  padding: 3px 10px;
  font-size: 12px;
}
.tp-tag button {
  border: none;
  background: none;
  color: inherit;
  cursor: pointer;
  font-size: 11px;
  padding: 0;
}
.tp-tag-field {
  border: none;
  outline: none;
  flex: 1;
  min-width: 120px;
  font-size: 13px;
  font-family: inherit;
  background: transparent;
}
.tp-members {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tp-member {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  border-bottom: 1px dashed var(--tt-border-light, #f5f0ee);
  padding: 6px 0;
}
.tp-member-name {
  font-weight: 600;
}
.tp-member-info {
  color: var(--tt-text-muted, #b0b0b0);
  font-size: 12px;
}
/* 生成 */

.tp-generate {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.tp-cost-note {
  font-size: 12px;
  line-height: 1.6;
  color: var(--tt-warning, #b85200);
  background: var(--tt-warning-bg, #fff3e0);
  border-radius: 10px;
  padding: 9px 12px;
}
.tp-thinking {
  border: 1px solid var(--tt-border-light, #f5f0ee);
  border-radius: 12px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.tp-thinking-stage {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
  animation: tp-pulse 1.6s ease-in-out infinite;
}
@keyframes tp-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.55; }
}
.tp-spinner {
  flex-shrink: 0;
  width: 13px;
  height: 13px;
  border: 2px solid var(--tt-border, #e0e0e0);
  border-top-color: var(--tt-primary);
  border-radius: 50%;
  animation: tp-spin 0.8s linear infinite;
}
@keyframes tp-spin {
  to { transform: rotate(360deg); }
}
.tp-thinking-hint {
  font-size: 12px;
  line-height: 1.6;
  color: var(--tt-text-secondary, #717171);
}
.tp-btn-ghost {
  border-color: var(--tt-border, #ebe3e0);
  background: transparent;
  color: var(--tt-text-secondary, #717171);
  font-size: 12px;
  padding: 6px 12px;
}
.tp-savebar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--tt-success-bg, #e8f5e9);
  color: var(--tt-success, #008a05);
}
.tp-savebar.failed {
  background: var(--tt-warning-bg, #fff3e0);
  color: var(--tt-warning, #b85200);
}
.tp-savebar.idle {
  background: var(--tt-surface-hover, #f2f0ee);
}
/* 行程地图 */
.tp-map {
  display: flex;
  flex-direction: column;
  gap: 8px;
  border: 1px solid var(--tt-border-light, #f5f0ee);
  border-radius: 14px;
  padding: 12px 14px;
  background: var(--tt-surface, #fff);
}
.tp-map-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
}
.tp-map-title {
  font-size: 13px;
  font-weight: 800;
}
.tp-map-hint {
  font-size: 12px;
  color: var(--tt-text-muted, #b0b0b0);
  line-height: 1.5;
}
.tp-map-empty {
  font-size: 12px;
  color: var(--tt-warning, #b85200);
  background: var(--tt-warning-bg, #fff3e0);
  border-radius: 8px;
  padding: 6px 10px;
}
.tp-apply {
  margin-top: 14px;
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--tt-surface-hover, #f2f0ee);
  border-radius: 12px;
  padding: 14px;
}
/* 底部 */
.tp-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-top: 1px solid var(--tt-border-light, #f5f0ee);
  padding-top: 12px;
}
.tp-dots {
  display: flex;
  gap: 6px;
}
.tp-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--tt-border, #ebe3e0);
}
.tp-dot.on {
  background: var(--tt-primary);
  width: 16px;
  border-radius: 9999px;
}
@media (max-width: 768px) {
  .tp-grid2 {
    grid-template-columns: 1fr;
  }
}
.tp-editorial-heading{border-top:1px solid var(--tt-border);padding-top:24px;margin-top:10px}.tp-editorial-heading>span{font-size:10px;letter-spacing:.16em;color:var(--tt-accent-ink)}.tp-editorial-heading h2{font-size:27px;color:var(--tt-primary);margin:9px 0}.tp-editorial-heading p{font-size:11px;color:var(--tt-text-secondary);margin:0 0 15px}.tp-area-select{padding:22px 0;border-top:1px solid var(--tt-border);border-bottom:1px solid var(--tt-border);display:flex;flex-direction:column;gap:14px}.tp-area-select h3{font-size:21px;color:var(--tt-primary);margin:0}.tp-area-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}.tp-area-grid button{display:flex;flex-direction:column;text-align:left;gap:7px;background:var(--tt-surface);border:1px solid var(--tt-border);border-radius:5px;padding:17px 14px;color:var(--tt-primary);cursor:pointer}.tp-area-grid button[aria-pressed=true]{border-color:var(--tt-accent);background:var(--tt-accent-light)}.tp-area-grid span{font-size:15px;font-weight:600}.tp-area-grid small{font-size:10px;color:var(--tt-accent-ink)}.tp-area-grid em{font-size:10px;font-style:normal;color:var(--tt-text-secondary);line-height:1.7}.tp-area-summary{font-size:12px;color:var(--tt-primary);margin:0}.tp-recommendation-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;margin-top:16px}.tp-region-group{margin-top:25px}.tp-selection-overview{display:flex;justify-content:space-between;gap:15px;flex-wrap:wrap;padding:18px 0;border-bottom:1px solid var(--tt-border);font-size:12px;color:var(--tt-primary)}.tp-selection-overview span{font-size:11px;color:var(--tt-text-secondary)}.tp-selected-list{font-size:11px;color:var(--tt-text-secondary);padding:12px 0}.tp-selected-list summary{cursor:pointer;margin-bottom:10px}.tp-selected-list button{border:1px solid var(--tt-border);background:var(--tt-surface);color:var(--tt-primary);padding:8px;margin:4px;border-radius:4px;cursor:pointer}.tp-guide-import{border:1px solid var(--tt-border);border-radius:7px;padding:22px;margin-top:25px}.tp-guide-import>summary{font-size:16px;font-weight:600;color:var(--tt-primary);cursor:pointer}.tp-guide-import>summary span{display:block;font-size:11px;color:var(--tt-text-secondary);font-weight:400;margin:8px 0 20px}.tp-community-note{margin:18px 0 0;padding:15px 0;font-size:11px;line-height:1.9;color:var(--tt-text-secondary)}.tp-community-note a{color:var(--tt-primary);text-decoration:underline}.tp-plan-brief{display:grid;grid-template-columns:1fr 1fr 1fr;border:1px solid var(--tt-border);border-radius:6px;background:var(--tt-surface);margin-bottom:12px}.tp-plan-brief>div{padding:20px;border-right:1px solid var(--tt-border)}.tp-plan-brief span{display:block;font-size:10px;color:var(--tt-accent-ink);margin-bottom:9px}.tp-plan-brief strong{font-size:13px;font-weight:600;color:var(--tt-primary);line-height:1.8;overflow-wrap:anywhere}.tp-preview-control{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:22px 0}.tp-preview-control strong{font-size:15px;color:var(--tt-primary)}.tp-preview-control p{font-size:11px;line-height:1.9;color:var(--tt-text-secondary);margin-bottom:0}.tp-preview-control button{flex-shrink:0}.tp-example-preview{margin-bottom:25px}.tp-step{border-radius:5px;padding:9px 12px}.tp-input,.tp-textarea{border-radius:5px}.tp-area-grid button:focus-visible{outline:2px solid var(--tt-accent);outline-offset:3px}@media(max-width:1000px){.tp-recommendation-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.tp-area-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:600px){.tp-recommendation-grid{grid-template-columns:1fr}.tp-plan-brief{grid-template-columns:1fr}.tp-plan-brief>div{border-right:0;border-bottom:1px solid var(--tt-border);padding:15px}.tp-preview-control{display:block}.tp-preview-control button{margin-top:16px}.tp-guide-import{padding:16px}.tp-step{padding:8px;font-size:11px}.tp-editorial-heading h2{font-size:24px}}
.tp-stay-address{display:flex;gap:8px;align-items:center}.tp-stay-address .tp-input{flex:1;min-width:0}.tp-stay-address .tp-btn{white-space:nowrap}.tp-stay-status{margin:6px 0 0;min-height:18px;font-size:12px;color:var(--tt-text-secondary)}.tp-stay-status.ok{color:#2f7d4f}.tp-stay-status.miss{color:#b0473a}
</style>

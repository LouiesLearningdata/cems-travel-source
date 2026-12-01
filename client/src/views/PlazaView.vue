<template>
  <div class="plaza-page">
    <div class="page-head plaza-head">
      <div>
        <h2>{{ t("全球旅行广场") }}</h2>
        <p>{{ t("小队里没拼到合适的旅伴？把行程公开出来，让全平台的人来找你。") }}</p>
      </div>
      <button class="btn-publish" @click="openCreate">{{ t("＋ 发布招募") }}</button>
    </div>

    <!-- 游客提示：可以随便逛，互动和发布需要登录 -->
    <div v-if="!auth.isAuthed" class="plaza-guest-tip">
      <span>{{ t("你正在以游客身份浏览广场，感兴趣的招募需登录后才能报名。") }}</span>
      <button class="plaza-guest-btn" @click="goLogin">{{ t("登录 / 注册") }}</button>
    </div>

    <div class="plaza-tabs">
      <button
        class="plaza-tab"
        :class="{ active: activeTab === 'feed' }"
        @click="switchTab('feed')"
      >{{ t("广场招募") }}</button>
      <button
        class="plaza-tab"
        :class="{ active: activeTab === 'mine' }"
        @click="switchTab('mine')"
      >{{ t("我的发布") }}<span v-if="plaza.myPosts.length" class="tab-count">{{ plaza.myPosts.length }}</span></button>
    </div>

    <!-- ============ 广场 ============ -->
    <template v-if="activeTab === 'feed'">
      <div class="filter-bar">
        <el-input
          v-model="plaza.keyword"
          class="f-search"
          :placeholder="t('搜索 slogan、目的地或发布者')"
          clearable
          @keyup.enter="applyFilters"
          @clear="applyFilters"
        >
          <template #prefix><span class="f-icon">🔍</span></template>
        </el-input>

        <el-select v-model="plaza.region" class="f-region" :placeholder="t('区域')">
          <el-option v-for="r in PLAZA_REGIONS" :key="r" :label="t(r)" :value="r" />
        </el-select>

        <div class="f-budget">
          <span class="f-label">{{ t("预算") }}</span>
          <el-input-number
            v-model="plaza.budgetMin"
            :min="0"
            :step="1000"
            :controls="false"
            :placeholder="t('最低')"
            class="f-num"
          />
          <span class="f-dash">—</span>
          <el-input-number
            v-model="plaza.budgetMax"
            :min="0"
            :step="1000"
            :controls="false"
            :placeholder="t('最高')"
            class="f-num"
          />
        </div>

        <el-date-picker
          v-model="dateRange"
          type="daterange"
          value-format="YYYY-MM-DD"
          range-separator="→"
          :start-placeholder="t('出发不早于')"
          :end-placeholder="t('返程不晚于')"
          class="f-dates"
          @change="onDateRangeChange"
        />

        <el-select v-model="plaza.sort" class="f-sort" :placeholder="t('排序')">
          <el-option v-for="s in PLAZA_SORTS" :key="s.key" :label="t(s.label)" :value="s.key" />
        </el-select>

        <button class="btn-primary" :disabled="plaza.loading" @click="applyFilters">{{ t("筛选") }}</button>
        <button v-if="plaza.filterActive" class="btn-ghost" @click="resetFilters">{{ t("重置") }}</button>
      </div>

      <div v-if="plaza.loadError" class="tt-banner-error">
        <span>{{ t(plaza.loadError) }}</span>
        <button class="btn-retry" :disabled="plaza.loading" @click="applyFilters">{{ t("重试") }}</button>
      </div>

      <div v-if="plaza.loading && !plaza.posts.length" class="plaza-empty">
        <div class="plaza-empty-icon">🧭</div>
        <p>{{ t("正在探索广场…") }}</p>
      </div>

      <div v-else-if="!plaza.posts.length" class="plaza-empty">
        <div class="plaza-empty-icon">🌍</div>
        <p class="plaza-empty-title">
          {{ plaza.filterActive ? t('没有符合条件的招募') : t('广场还很安静') }}
        </p>
        <p class="plaza-empty-hint">
          {{ plaza.filterActive ? t('换个关键词或放宽预算试试') : t('成为第一个发出邀请的人吧') }}
        </p>
      </div>

      <template v-else>
        <div class="plaza-grid">
          <article
            v-for="p in plaza.posts"
            :key="p.id"
            class="plaza-card"
            @click="openDetail(p.id)"
          >
            <div class="plaza-cover" :style="{ background: gradientFor(p.destination + p.slogan) }">
              <span class="cover-emoji">{{ REGION_EMOJI[p.region] || '🌍' }}</span>
              <span class="cover-chip">{{ t(p.region) }}</span>
              <span class="cover-days">{{ p.days }} {{ t("天") }}</span>
              <span v-if="p.my_interest === 'interested'" class="cover-fav">💗</span>
            </div>

            <div class="plaza-body">
              <h3 class="plaza-slogan">{{ p.slogan }}</h3>

              <div class="plaza-line">
                <span class="plaza-pin">📍</span>
                <span class="plaza-dest">{{ p.destination }}</span>
              </div>
              <div class="plaza-line muted">
                <span class="plaza-pin">📅</span>
                {{ fmtShort(p.start_date) }} ~ {{ fmtShort(p.end_date) }}
              </div>

              <div class="plaza-meta">
                <span class="meta-budget">
                  {{ currencySymbol(p.currency) }}{{ fmtMoney(p.budget_per_person) }}
                  <em>{{ t("/ 人") }}</em>
                </span>
                <span class="meta-people">{{ t("想找") }} {{ p.headcount }} {{ t("人") }}</span>
              </div>

              <p v-if="p.note" class="plaza-note">{{ p.note }}</p>

              <footer class="plaza-foot">
                <div class="author-mini">
                  <span class="avatar-mini">{{ initialOf(p.author?.nickname) }}</span>
                  <span class="author-name">{{ p.author?.nickname || t('旅人') }}</span>
                </div>
                <span class="interest-count">💗 {{ p.interest_count }}</span>
              </footer>
            </div>
          </article>
        </div>

        <div class="plaza-more">
          <button
            v-if="plaza.hasMore"
            class="btn-ghost"
            :disabled="plaza.loadingMore"
            @click="plaza.loadMore()"
          >{{ plaza.loadingMore ? t('加载中…') : t('加载更多') }}</button>
          <span v-else class="plaza-end">{{ t("已经到底啦 · 共") }} {{ plaza.total }} {{ t("条招募") }}</span>
        </div>
      </template>
    </template>

    <!-- ============ 我的发布 ============ -->
    <template v-else>
      <div v-if="!plaza.myPosts.length" class="plaza-empty">
        <div class="plaza-empty-icon">📮</div>
        <p class="plaza-empty-title">{{ t("你还没有发布过招募") }}</p>
        <p class="plaza-empty-hint">{{ t("把想去的地方发上广场，让有兴趣的人来找你") }}</p>
        <button class="btn-primary" style="margin-top: 12px" @click="openCreate">{{ t("＋ 发布招募") }}</button>
      </div>

      <div v-else class="plaza-grid">
        <article v-for="p in plaza.myPosts" :key="p.id" class="plaza-card is-mine">
          <div
            class="plaza-cover"
            :class="{ 'is-closed': p.status === 'closed' }"
            :style="{ background: gradientFor(p.destination + p.slogan) }"
          >
            <span class="cover-emoji">{{ REGION_EMOJI[p.region] || '🌍' }}</span>
            <span class="cover-chip">{{ t(p.region) }}</span>
            <span class="cover-status">{{ p.status === 'open' ? t('招募中') : t('已结束') }}</span>
          </div>

          <div class="plaza-body">
            <h3 class="plaza-slogan">{{ p.slogan }}</h3>
            <div class="plaza-line">
              <span class="plaza-pin">📍</span>
              <span class="plaza-dest">{{ p.destination }}</span>
            </div>
            <div class="plaza-line muted">
              <span class="plaza-pin">📅</span>
              {{ fmtShort(p.start_date) }} ~ {{ fmtShort(p.end_date) }}
            </div>
            <div class="plaza-meta">
              <span class="meta-budget">
                {{ currencySymbol(p.currency) }}{{ fmtMoney(p.budget_per_person) }} <em>{{ t("/ 人") }}</em>
              </span>
              <span class="meta-people">💗 {{ p.interest_count }} {{ t("人感兴趣") }}</span>
            </div>

            <div class="mine-actions">
              <button class="mini-btn" @click.stop="openDetail(p.id)">{{ t("查看报名") }}</button>
              <button class="mini-btn" @click.stop="openEdit(p)">{{ t("编辑") }}</button>
              <button class="mini-btn" @click.stop="toggleStatus(p)">
                {{ p.status === 'open' ? t('结束招募') : t('重新开启') }}
              </button>
              <button class="mini-btn danger" @click.stop="handleDelete(p)">{{ t("删除") }}</button>
            </div>
          </div>
        </article>
      </div>
    </template>

    <!-- ============ 详情弹窗 ============ -->
    <el-dialog
      v-model="detailVisible"
      width="620px"
      top="6vh"
      :show-close="true"
      class="plaza-detail-dialog"
    >
      <template #header>
        <div v-if="detail.post" class="detail-hero" :style="{ background: gradientFor(detail.post.destination + detail.post.slogan) }">
          <span class="hero-emoji">{{ REGION_EMOJI[detail.post.region] || '🌍' }}</span>
          <div class="hero-text">
            <h3>{{ detail.post.slogan }}</h3>
            <p>📍 {{ detail.post.destination }} · {{ t(detail.post.region) }}</p>
          </div>
          <span class="hero-status" :class="{ closed: detail.post.status === 'closed' }">
            {{ detail.post.status === 'open' ? t('招募中') : t('已结束') }}
          </span>
        </div>
      </template>

      <div v-if="detail.post" class="detail-body">
        <div class="detail-grid">
          <div class="detail-cell">
            <label>{{ t("出行时间") }}</label>
            <div>{{ fmtShort(detail.post.start_date) }} ~ {{ fmtShort(detail.post.end_date) }}</div>
            <small>{{ detail.post.days }} {{ t("天") }}</small>
          </div>
          <div class="detail-cell">
            <label>{{ t("人均预算") }}</label>
            <div class="strong">
              {{ currencySymbol(detail.post.currency) }}{{ fmtMoney(detail.post.budget_per_person) }}
            </div>
            <small>{{ detail.post.currency }}</small>
          </div>
          <div class="detail-cell">
            <label>{{ t("招募人数") }}</label>
            <div class="strong">{{ detail.post.headcount }} {{ t("人") }}</div>
            <small>{{ t("想找同行者") }}</small>
          </div>
          <div class="detail-cell">
            <label>{{ t("浏览") }}</label>
            <div class="strong">{{ detail.post.view_count }}</div>
            <small>{{ fmtAgo(detail.post.create_time) }}{{ t("发布") }}</small>
          </div>
        </div>

        <section v-if="detail.post.note" class="detail-section">
          <h4>{{ t("招募说明") }}</h4>
          <p class="detail-note">{{ detail.post.note }}</p>
        </section>

        <section class="detail-section">
          <h4>{{ t("关于发布者") }}</h4>
          <div class="author-card">
            <div class="author-avatar">{{ initialOf(detail.post.author?.nickname) }}</div>
            <div class="author-info">
              <div class="author-name">{{ detail.post.author?.nickname || t('旅人') }}</div>
              <p class="author-bio">
                {{ detail.post.author?.bio || t('TA 还没有填写个人介绍') }}
              </p>
              <div v-if="socialOf(detail.post).length" class="social-links">
                <a
                  v-for="l in socialOf(detail.post)"
                  :key="l.platform + l.url"
                  class="social-chip"
                  :style="{ color: platformMeta(l.platform).color, background: platformMeta(l.platform).color + '14' }"
                  :href="l.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  @click.stop
                >
                  <span class="social-icon">{{ platformMeta(l.platform).icon }}</span>
                  {{ t(platformMeta(l.platform).label) }}
                </a>
              </div>
              <p v-else class="author-bio muted">{{ t("未添加社交平台链接") }}</p>
            </div>
          </div>
        </section>

        <section v-if="detail.isAuthor" class="detail-section">
          <h4>{{ t("感兴趣的人（") }}{{ detail.interests.length }}）</h4>
          <div v-if="!detail.interests.length" class="interest-empty"> {{ t("还没有人报名，多分享到群里试试") }} </div>
          <div v-else class="interest-list">
            <div v-for="it in detail.interests" :key="it.user_id" class="interest-item">
              <span class="interest-avatar">{{ initialOf(it.nickname) }}</span>
              <div class="interest-main">
                <div class="interest-name">{{ it.nickname }}</div>
                <div v-if="it.message" class="interest-msg">{{ it.message }}</div>
              </div>
              <span class="interest-time">{{ fmtShort(it.create_time) }}</span>
            </div>
          </div>
        </section>
      </div>

      <template #footer>
        <div v-if="detail.post" class="detail-footer">
          <template v-if="detail.isAuthor">
            <span class="footer-hint">{{ t("这是你发布的招募") }}</span>
            <div class="footer-actions">
              <button class="mini-btn" @click="openEdit(detail.post!)">{{ t("编辑") }}</button>
              <button class="mini-btn" @click="toggleStatus(detail.post!)">
                {{ detail.post.status === 'open' ? t('结束招募') : t('重新开启') }}
              </button>
            </div>
          </template>
          <template v-else>
            <el-input
              v-model="interestMsg"
              class="interest-input"
              maxlength="200"
              show-word-limit
              :placeholder="t('给发布者留句话，例如：我时间完全对得上，可以加个微信聊聊')"
            />
            <button
              class="btn-primary"
              :class="{ 'is-on': detail.post.my_interest === 'interested' }"
              :disabled="interestBusy || detail.post.status === 'closed'"
              @click="handleToggleInterest"
            >
              {{
                detail.post.status === 'closed' ? t('招募已结束')
                  : detail.post.my_interest === 'interested' ? t('取消感兴趣') : t('💗 我感兴趣')
              }}
            </button>
          </template>
        </div>
      </template>
    </el-dialog>

    <!-- ============ 发布 / 编辑弹窗 ============ -->
    <el-dialog
      v-model="formVisible"
      :title="editingId ? t('编辑招募') : t('发布旅行招募')"
      width="600px"
      top="4vh"
      :close-on-click-modal="false"
      class="plaza-form-dialog"
    >
      <div class="form-body">
        <div class="form-field">
          <label class="form-label">{{ t("旅行 Slogan") }} <span class="req">*</span></label>
          <el-input
            v-model="form.slogan"
            maxlength="40"
            show-word-limit
            :placeholder="t('一句话说清这是什么旅行，例如：国庆冰岛环岛追极光')"
          />
        </div>

        <div class="form-row">
          <div class="form-field grow">
            <label class="form-label">{{ t("预期目的地") }} <span class="req">*</span></label>
            <el-input v-model="form.destination" maxlength="100" :placeholder="t('城市 / 国家，例如：冰岛 雷克雅未克')" />
          </div>
          <div class="form-field">
            <label class="form-label">{{ t("所属区域") }}</label>
            <el-select v-model="form.region" style="width: 130px">
              <el-option v-for="r in PLAZA_REGIONS" :key="r" :label="t(r)" :value="r" />
            </el-select>
          </div>
        </div>

        <div class="form-field">
          <label class="form-label">{{ t("出行时间") }} <span class="req">*</span></label>
          <el-date-picker
            v-model="form.dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            range-separator="→"
            :start-placeholder="t('出发日期')"
            :end-placeholder="t('返程日期')"
            style="width: 100%"
          />
        </div>

        <div class="form-row">
          <div class="form-field grow">
            <label class="form-label">{{ t("人均预算") }}</label>
            <el-input-number
              v-model="form.budget_per_person"
              :min="0"
              :step="500"
              :controls="false"
              style="width: 100%"
              placeholder="0"
            />
          </div>
          <div class="form-field">
            <label class="form-label">{{ t("币种") }}</label>
            <el-select v-model="form.currency" style="width: 130px">
              <el-option v-for="c in CURRENCIES" :key="c.code" :label="t(c.label)" :value="c.code" />
            </el-select>
          </div>
          <div class="form-field">
            <label class="form-label">{{ t("招募人数") }}</label>
            <el-input-number v-model="form.headcount" :min="1" :max="99" style="width: 120px" />
          </div>
        </div>

        <div class="form-field">
          <label class="form-label">{{ t("招募说明") }}</label>
          <el-input
            v-model="form.note"
            type="textarea"
            :rows="3"
            maxlength="500"
            show-word-limit
            :placeholder="t('行程安排、住宿偏好、对同伴的期待…')"
          />
        </div>

        <div class="form-divider"><span>{{ t("关于我") }}</span></div>
        <p class="form-hint">{{ t("这些信息会展示在招募里，方便别人了解你；保存后下次发帖会自动带上。") }}</p>

        <div class="form-field">
          <label class="form-label">{{ t("个人介绍") }}</label>
          <el-input
            v-model="formBio"
            type="textarea"
            :rows="2"
            maxlength="300"
            show-word-limit
            :placeholder="t('例如：90 后设计师，去过 12 个国家，喜欢慢节奏和本地市集')"
          />
        </div>

        <div class="form-field">
          <label class="form-label">{{ t("社交平台") }}</label>
          <div v-for="(l, i) in formLinks" :key="i" class="link-row">
            <el-select v-model="l.platform" style="width: 126px">
              <el-option v-for="sp in SOCIAL_PLATFORMS" :key="sp.key" :label="t(sp.label)" :value="sp.key" />
            </el-select>
            <el-input
              v-model.trim="l.url"
              class="link-url"
              :placeholder="t(platformMeta(l.platform).placeholder)"
            />
            <button class="link-remove" @click="removeLink(i)">✕</button>
          </div>
          <button v-if="formLinks.length < 6" class="link-add" @click="addLink">{{ t("＋ 添加链接") }}</button>
        </div>
      </div>

      <template #footer>
        <button class="btn-ghost" @click="formVisible = false">{{ t("取消") }}</button>
        <button class="btn-primary" :disabled="plaza.submitting" @click="handleSubmit">
          {{ plaza.submitting ? t('提交中…') : editingId ? t('保存修改') : t('发布到广场') }}
        </button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { t, locale, formatDate } from '@/i18n'
import { ref, reactive, onMounted, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  usePlazaStore,
  PLAZA_REGIONS,
  PLAZA_SORTS,
  CURRENCIES,
  SOCIAL_PLATFORMS,
  REGION_EMOJI,
  currencySymbol,
  platformMeta,
} from '@/stores/plaza'
import type { TravelPost, PostDraft, SocialLink, PostInterest } from '@/stores/plaza'
import { useAuthStore } from '@/stores/auth'
import { useAuthGuard } from '@/utils/authGuard'

const plaza = usePlazaStore()
const auth = useAuthStore()
const { requireAuth, goLogin } = useAuthGuard()

const activeTab = ref<'feed' | 'mine'>('feed')
const dateRange = ref<[string, string] | null>(null)

// ---------- 详情 ----------
const detailVisible = ref(false)
const detailLoading = ref(false)
const interestMsg = ref('')
const interestBusy = ref(false)
const detail = reactive<{ post: TravelPost | null; interests: PostInterest[]; isAuthor: boolean }>({
  post: null,
  interests: [],
  isAuthor: false,
})

// ---------- 发布 / 编辑 ----------
const formVisible = ref(false)
const editingId = ref<number | null>(null)
const formBio = ref('')
const formLinks = ref<SocialLink[]>([])
const form = reactive<PostDraft>({
  slogan: '',
  destination: '',
  region: '不限',
  dateRange: null,
  budget_per_person: 8000,
  currency: 'CNY',
  headcount: 2,
  note: '',
})

onMounted(async () => {
  // 广场列表是公开读的，游客也能浏览；个人相关的数据只在登录后拉取
  await plaza.loadFeed(true)
  if (!auth.isAuthed) return
  await Promise.all([plaza.loadMyPosts(), plaza.loadMyProfileExt()])
})

// 登录状态变化后补拉个人数据（例如从登录页回跳到广场）
watch(
  () => auth.isAuthed,
  (authed) => {
    if (authed) void Promise.all([plaza.loadMyPosts(), plaza.loadMyProfileExt()])
  },
)

// 排序变化直接刷新
watch(() => plaza.sort, () => applyFilters())

async function switchTab(tab: 'feed' | 'mine') {
  if (tab === 'mine' && !(await requireAuth(t('查看我的发布')))) return
  activeTab.value = tab
  if (tab === 'mine') void plaza.loadMyPosts()
}

function applyFilters() {
  void plaza.loadFeed(true)
}

function resetFilters() {
  plaza.resetFilters()
  dateRange.value = null
  void plaza.loadFeed(true)
}

function onDateRangeChange(v: [string, string] | null) {
  plaza.dateFrom = v?.[0] || ''
  plaza.dateTo = v?.[1] || ''
}

async function openDetail(id: number) {
  detailVisible.value = true
  detailLoading.value = true
  detail.post = null
  detail.interests = []
  detail.isAuthor = false
  interestMsg.value = ''
  try {
    const res = await plaza.getPostDetail(id)
    detail.post = res.post
    detail.interests = res.interests
    detail.isAuthor = res.isAuthor
  } catch (e: any) {
    ElMessage.error(e?.message || t('加载详情失败'))
    detailVisible.value = false
  } finally {
    detailLoading.value = false
  }
}

async function handleToggleInterest() {
  if (!detail.post) return
  if (!(await requireAuth(t('标记感兴趣')))) return
  interestBusy.value = true
  try {
    const { status } = await plaza.toggleInterest(detail.post.id, interestMsg.value)
    detail.post.my_interest = status === 'interested' ? 'interested' : ''
    detail.post.interest_count = Math.max(0, detail.post.interest_count + (status === 'interested' ? 1 : -1))
    ElMessage({
      message: status === 'interested' ? t('已标记为感兴趣，发布者会看到你的留言') : t('已取消感兴趣'),
      type: 'success',
      duration: 2000,
      showClose: false,
      customClass: 'add-success-msg',
    })
    if (status === 'interested') interestMsg.value = ''
  } catch (e: any) {
    ElMessage.error(e?.message || t('操作失败'))
  } finally {
    interestBusy.value = false
  }
}

// ---------- 发布 / 编辑 ----------
function emptyDraft(): PostDraft {
  return {
    slogan: '',
    destination: '',
    region: t('不限'),
    dateRange: null,
    budget_per_person: 8000,
    currency: 'CNY',
    headcount: 2,
    note: '',
  }
}

async function openCreate() {
  if (!(await requireAuth(t('发布招募')))) return
  editingId.value = null
  Object.assign(form, emptyDraft())
  // 预填上次保存过的个人介绍与社交链接
  formBio.value = plaza.myBio
  formLinks.value = plaza.mySocialLinks.map((l) => ({ ...l }))
  if (!formLinks.value.length) formLinks.value = [{ platform: 'xiaohongshu', url: '' }]
  formVisible.value = true
}

function openEdit(p: TravelPost) {
  editingId.value = p.id
  Object.assign(form, {
    slogan: p.slogan,
    destination: p.destination,
    region: p.region || t('不限'),
    dateRange: [p.start_date, p.end_date] as [string, string],
    budget_per_person: Number(p.budget_per_person) || 0,
    currency: p.currency || 'CNY',
    headcount: Number(p.headcount) || 2,
    note: p.note || '',
  })
  formBio.value = plaza.myBio
  formLinks.value = plaza.mySocialLinks.length
    ? plaza.mySocialLinks.map((l) => ({ ...l }))
    : [{ platform: 'xiaohongshu', url: '' }]
  formVisible.value = true
}

function addLink() {
  if (formLinks.value.length >= 6) return
  formLinks.value.push({ platform: 'other', url: '' })
}

function removeLink(i: number) {
  formLinks.value.splice(i, 1)
}

function validate(): string {
  if (!form.slogan.trim()) return t('请填写旅行 slogan')
  if (!form.destination.trim()) return t('请填写预期目的地')
  if (!form.dateRange?.[0] || !form.dateRange?.[1]) return t('请选择出行时间')
  if (form.dateRange[1] < form.dateRange[0]) return t('返程日期不能早于出发日期')
  if (Number(form.headcount) < 1) return t('招募人数至少 1 人')
  for (const l of formLinks.value) {
    if (l.url && !/^https?:\/\//i.test(l.url)) {
      return (locale.value==='zh-CN'?`「${platformMeta(l.platform).label}」的链接需要以 http:// 或 https:// 开头`:`The ${t(platformMeta(l.platform).label)} link must start with http:// or https://`)
    }
  }
  return ''
}

async function handleSubmit() {
  const err = validate()
  if (err) {
    ElMessage.warning(err)
    return
  }
  const links = formLinks.value.filter((l) => !!l.url)
  try {
    if (editingId.value) {
      await plaza.updatePost(editingId.value, { ...form })
      // 编辑时表单里同样展示了名片，改动一并保存
      await plaza.saveMyProfileExt(formBio.value, links)
      ElMessage.success(t('招募已更新'))
    } else {
      await plaza.createPost({ ...form }, formBio.value, links)
      ElMessage.success(t('已发布到全球旅行广场'))
    }
    formVisible.value = false
    await Promise.all([plaza.loadFeed(true), plaza.loadMyPosts()])
    if (detailVisible.value && detail.post) {
      const res = await plaza.getPostDetail(detail.post.id)
      detail.post = res.post
      detail.interests = res.interests
      detail.isAuthor = res.isAuthor
    }
  } catch (e: any) {
    ElMessage.error(e?.message || t('提交失败'))
  }
}

async function toggleStatus(p: TravelPost) {
  const next = p.status === 'open' ? 'closed' : 'open'
  try {
    await plaza.setPostStatus(p.id, next)
    ElMessage.success(next === 'closed' ? t('招募已结束') : t('招募已重新开启'))
    await Promise.all([plaza.loadFeed(true), plaza.loadMyPosts()])
    if (detailVisible.value && detail.post?.id === p.id) {
      detail.post.status = next
    }
  } catch (e: any) {
    ElMessage.error(e?.message || t('操作失败'))
  }
}

async function handleDelete(p: TravelPost) {
  try {
    await ElMessageBox.confirm(
      (locale.value==='zh-CN'?`确定删除招募「${p.slogan}」吗？相关的报名记录也会一并清除，且不可恢复。`:`Delete invitation “${p.slogan}”? Its responses will also be deleted. This cannot be undone.`),
      t('删除招募'),
      { type: 'warning', confirmButtonText: t('删除'), cancelButtonText: t('取消') },
    )
    await plaza.deletePost(p.id)
    ElMessage.success(t('招募已删除'))
    if (detailVisible.value && detail.post?.id === p.id) detailVisible.value = false
    await plaza.loadMyPosts()
  } catch (e: any) {
    if (e !== 'cancel') ElMessage.error(e?.message || t('删除失败'))
  }
}

// ---------- 展示辅助 ----------
const GRADIENTS = [
  'linear-gradient(135deg,#FF6B6B 0%,#FF8E53 100%)',
  'linear-gradient(135deg,#4FACFE 0%,#00C6FB 100%)',
  'linear-gradient(135deg,#43E97B 0%,#38D9C0 100%)',
  'linear-gradient(135deg,#FA709A 0%,#F6D365 100%)',
  'linear-gradient(135deg,#A18CD1 0%,#FBC2EB 100%)',
  'linear-gradient(135deg,#667EEA 0%,#764BA2 100%)',
  'linear-gradient(135deg,#F093FB 0%,#F5576C 100%)',
  'linear-gradient(135deg,#2AF598 0%,#009EFD 100%)',
  'linear-gradient(135deg,#30CFD0 0%,#4A67D6 100%)',
  'linear-gradient(135deg,#FF9A9E 0%,#FECFEF 100%)',
]

function gradientFor(seed: string): string {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return GRADIENTS[h % GRADIENTS.length]
}

function socialOf(p: TravelPost): SocialLink[] {
  return (p.author?.social_links || []).filter((l) => !!l?.url)
}

function initialOf(name?: string): string {
  return name && name.trim() ? name.trim().charAt(0).toUpperCase() : '?'
}

function fmtShort(d: string): string {
  if (!d) return ''
  return d.slice(5).replace('-', '/')
}

function fmtMoney(v: number): string {
  const n = Number(v) || 0
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

function fmtAgo(iso: string): string {
  if (!iso) return ''
  const timestamp = new Date(iso).getTime()
  if (Number.isNaN(timestamp)) return ''
  const diff = Date.now() - timestamp
  const day = Math.floor(diff / 86400000)
  if (day <= 0) return t('今天')
  if (day < 30) return (locale.value === 'zh-CN' ? `${day} 天前` : `${day} days ago`)
  const month = Math.floor(day / 30)
  return (locale.value === 'zh-CN' ? `${month} 个月前` : `${month} months ago`)
}
</script>

<style scoped>
.plaza-page {
  max-width: 1180px;
}

.plaza-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.plaza-head h2 {
  margin: 0 0 6px;
}

/* ---- Tab ---- */
.plaza-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 18px;
  border-bottom: 1px solid var(--tt-border);
}
.plaza-tab {
  position: relative;
  padding: 10px 16px;
  border: none;
  background: none;
  font-size: 15px;
  font-weight: 600;
  color: var(--tt-text-secondary);
  cursor: pointer;
  border-radius: var(--tt-radius-sm) var(--tt-radius-sm) 0 0;
  transition: color var(--tt-transition), background var(--tt-transition);
}
.plaza-tab:hover {
  color: var(--tt-ink);
  background: var(--tt-surface-soft);
}
.plaza-tab.active {
  color: var(--tt-primary);
}
.plaza-tab.active::after {
  content: '';
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: var(--tt-primary);
}
.tab-count {
  display: inline-block;
  margin-left: 6px;
  padding: 0 6px;
  min-width: 18px;
  height: 18px;
  line-height: 18px;
  border-radius: var(--tt-radius-full);
  background: var(--tt-primary-soft);
  color: var(--tt-primary);
  font-size: 12px;
  font-weight: 700;
}

/* ---- 筛选栏 ---- */
.filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  margin-bottom: 20px;
  background: var(--tt-surface);
  border: 1px solid var(--tt-border-light);
  border-radius: var(--tt-radius-lg);
  box-shadow: var(--tt-shadow-card);
}
.f-search {
  width: 260px;
}
.f-icon {
  color: var(--tt-text-muted);
}
.f-region {
  width: 120px;
}
.f-sort {
  width: 150px;
}
.f-dates {
  width: 260px;
}
.f-budget {
  display: flex;
  align-items: center;
  gap: 6px;
}
.f-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--tt-text-secondary);
}
.f-num {
  width: 92px;
}
.f-dash {
  color: var(--tt-text-muted);
}
.f-num :deep(.el-input__inner) {
  text-align: left;
}

/* ---- 卡片 ---- */
.plaza-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(272px, 1fr));
  gap: 18px;
}
.plaza-card {
  background: var(--tt-surface);
  border: 1px solid var(--tt-border-light);
  border-radius: var(--tt-radius-lg);
  overflow: hidden;
  cursor: pointer;
  box-shadow: var(--tt-shadow-card);
  transition: transform var(--tt-transition), box-shadow var(--tt-transition);
}
.plaza-card:hover {
  transform: translateY(-4px);
  box-shadow: var(--tt-shadow-hover);
}

.plaza-cover {
  position: relative;
  height: 92px;
  display: flex;
  align-items: center;
  padding: 0 16px;
}
.plaza-cover.is-closed {
  filter: grayscale(0.7);
  opacity: 0.7;
}
.cover-emoji {
  font-size: 34px;
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.18));
}
.cover-chip,
.cover-days,
.cover-status,
.cover-fav {
  position: absolute;
  padding: 3px 10px;
  border-radius: var(--tt-radius-full);
  background: rgba(255, 255, 255, 0.92);
  color: #222;
  font-size: 12px;
  font-weight: 700;
  backdrop-filter: blur(4px);
}
.cover-chip {
  top: 10px;
  right: 10px;
}
.cover-days {
  bottom: 10px;
  right: 10px;
}
.cover-status {
  top: 10px;
  right: 10px;
}
.cover-fav {
  bottom: 10px;
  left: 10px;
  color: var(--tt-primary);
}

.plaza-body {
  padding: 14px 16px 12px;
}
.plaza-slogan {
  margin: 0 0 10px;
  font-size: 17px;
  font-weight: 700;
  line-height: 1.4;
  letter-spacing: -0.01em;
  color: var(--tt-ink);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.plaza-line {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
  color: var(--tt-ink-soft);
  margin-bottom: 4px;
}
.plaza-line.muted {
  color: var(--tt-text-secondary);
}
.plaza-pin {
  font-size: 12px;
}
.plaza-dest {
  font-weight: 600;
}

.plaza-meta {
  display: flex;
  align-items: baseline;
  gap: 12px;
  margin: 10px 0 8px;
  padding: 8px 10px;
  border-radius: var(--tt-radius-sm);
  background: var(--tt-surface-soft);
}
.meta-budget {
  font-size: 17px;
  font-weight: 800;
  color: var(--tt-primary);
  letter-spacing: -0.01em;
}
.meta-budget em {
  font-size: 12px;
  font-style: normal;
  font-weight: 600;
}
.meta-people {
  font-size: 13px;
  color: var(--tt-text-secondary);
  font-weight: 500;
}

.plaza-note {
  margin: 0 0 10px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--tt-text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.plaza-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 10px;
  border-top: 1px solid var(--tt-border-light);
}
.author-mini {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.avatar-mini {
  width: 24px;
  height: 24px;
  border-radius: var(--tt-radius-full);
  background: var(--tt-primary-soft);
  color: var(--tt-primary);
  font-size: 12px;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.author-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--tt-ink-soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.interest-count {
  font-size: 13px;
  font-weight: 600;
  color: var(--tt-text-secondary);
  flex-shrink: 0;
}

/* ---- 我的发布操作 ---- */
.mine-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--tt-border-light);
}
.mini-btn {
  padding: 5px 10px;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  background: var(--tt-surface);
  color: var(--tt-ink-soft);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: all var(--tt-transition-fast);
}
.mini-btn:hover {
  border-color: var(--tt-primary-border);
  color: var(--tt-primary);
  background: var(--tt-primary-soft);
}
.mini-btn.danger:hover {
  border-color: var(--tt-danger);
  color: var(--tt-danger);
  background: var(--tt-danger-bg);
}

/* ---- 空态 / 更多 ---- */
.plaza-empty {
  padding: 64px 20px;
  text-align: center;
}
.plaza-empty-icon {
  font-size: 44px;
  margin-bottom: 10px;
}
.plaza-empty-title {
  margin: 0 0 4px;
  font-size: 16px;
  font-weight: 700;
  color: var(--tt-ink);
}
.plaza-empty-hint {
  margin: 0;
  font-size: 14px;
  color: var(--tt-text-secondary);
}
.plaza-more {
  display: flex;
  justify-content: center;
  padding: 28px 0 8px;
}
.plaza-end {
  font-size: 13px;
  color: var(--tt-text-muted);
}

/* ---- 按钮 ---- */
.btn-primary {
  padding: 9px 18px;
  border: none;
  border-radius: var(--tt-radius-md);
  background: var(--tt-primary);
  color: #fff;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  transition: background var(--tt-transition);
}
.btn-primary:hover:not(:disabled) {
  background: var(--tt-primary-hover);
}
.btn-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn-primary.is-on {
  background: var(--tt-surface);
  color: var(--tt-primary);
  border: 1px solid var(--tt-primary-border);
}
.btn-ghost {
  padding: 9px 18px;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-md);
  background: var(--tt-surface);
  color: var(--tt-ink-soft);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: all var(--tt-transition);
}
.btn-ghost:hover:not(:disabled) {
  border-color: var(--tt-primary-border);
  color: var(--tt-primary);
}
.btn-ghost:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn-publish {
  padding: 10px 20px;
  border: none;
  border-radius: var(--tt-radius-md);
  background: var(--tt-primary);
  color: #fff;
  font-size: 15px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: var(--tt-shadow-md);
  transition: background var(--tt-transition), transform var(--tt-transition);
}
.btn-publish:hover {
  background: var(--tt-primary-hover);
  transform: translateY(-1px);
}

/* ---- 游客提示条 ---- */
.plaza-guest-tip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
  padding: 10px 16px;
  background: var(--tt-primary-soft);
  border: 1px solid var(--tt-primary-border);
  border-radius: var(--tt-radius-md);
  font-size: 13px;
  color: var(--tt-text-secondary);
}
.plaza-guest-btn {
  flex-shrink: 0;
  padding: 6px 16px;
  border: none;
  border-radius: var(--tt-radius-sm);
  background: var(--tt-primary);
  color: #fff;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  font-family: var(--tt-font-sans);
  transition: background var(--tt-transition-fast);
}
.plaza-guest-btn:hover {
  background: var(--tt-primary-hover);
}

/* ---- 详情弹窗 ---- */
/* 关闭按钮压在渐变色头图上：加深色半透明圆底 + 白色叉号，保证任何底色都看得清 */
.plaza-detail-dialog .el-dialog__headerbtn {
  top: 14px;
  right: 14px;
  width: 30px;
  height: 30px;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.32);
  transition: background var(--tt-transition-fast);
}
.plaza-detail-dialog .el-dialog__headerbtn:hover,
.plaza-detail-dialog .el-dialog__headerbtn:focus {
  background: rgba(0, 0, 0, 0.55);
}
.plaza-detail-dialog .el-dialog__headerbtn .el-dialog__close {
  color: #fff !important;
  font-size: 15px;
}
.detail-hero {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 18px 20px;
  border-radius: var(--tt-radius-md);
  color: #fff;
  position: relative;
}
.hero-emoji {
  font-size: 38px;
  filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.2));
}
.hero-text {
  min-width: 0;
  flex: 1;
}
.hero-text h3 {
  margin: 0 0 4px;
  font-size: 20px;
  font-weight: 800;
  letter-spacing: -0.02em;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
}
.hero-text p {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  opacity: 0.95;
}
.hero-status {
  padding: 4px 12px;
  border-radius: var(--tt-radius-full);
  background: rgba(255, 255, 255, 0.92);
  color: #222;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}
.hero-status.closed {
  background: rgba(0, 0, 0, 0.45);
  color: #fff;
}

.detail-body {
  max-height: 60vh;
  overflow-y: auto;
  padding-right: 4px;
}
.detail-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  margin-bottom: 18px;
}
.detail-cell {
  padding: 12px;
  border-radius: var(--tt-radius-md);
  background: var(--tt-surface-soft);
}
.detail-cell label {
  display: block;
  margin-bottom: 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--tt-text-secondary);
}
.detail-cell div {
  font-size: 15px;
  font-weight: 600;
  color: var(--tt-ink);
}
.detail-cell .strong {
  font-size: 18px;
  font-weight: 800;
  color: var(--tt-primary);
}
.detail-cell small {
  display: block;
  margin-top: 2px;
  font-size: 11px;
  color: var(--tt-text-muted);
}

.detail-section {
  margin-bottom: 18px;
}
.detail-section h4 {
  margin: 0 0 10px;
  font-size: 14px;
  font-weight: 700;
  color: var(--tt-ink);
}
.detail-note {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  color: var(--tt-ink-soft);
  white-space: pre-wrap;
}

.author-card {
  display: flex;
  gap: 12px;
  padding: 14px;
  border-radius: var(--tt-radius-md);
  border: 1px solid var(--tt-border-light);
}
.author-avatar {
  width: 44px;
  height: 44px;
  border-radius: var(--tt-radius-full);
  background: var(--tt-primary-soft);
  color: var(--tt-primary);
  font-size: 19px;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.author-info {
  min-width: 0;
  flex: 1;
}
.author-name {
  font-size: 15px;
  font-weight: 700;
  color: var(--tt-ink);
  margin-bottom: 4px;
}
.author-bio {
  margin: 0 0 8px;
  font-size: 13px;
  line-height: 1.55;
  color: var(--tt-text-secondary);
}
.author-bio.muted {
  margin: 0;
  font-size: 12px;
  color: var(--tt-text-muted);
}
.social-links {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.social-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border-radius: var(--tt-radius-full);
  font-size: 12px;
  font-weight: 700;
  text-decoration: none;
  transition: transform var(--tt-transition-fast);
}
.social-chip:hover {
  transform: translateY(-1px);
}
.social-icon {
  font-size: 13px;
}

.interest-empty {
  padding: 16px;
  border-radius: var(--tt-radius-md);
  background: var(--tt-surface-soft);
  font-size: 13px;
  color: var(--tt-text-secondary);
  text-align: center;
}
.interest-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.interest-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--tt-radius-md);
  background: var(--tt-surface-soft);
}
.interest-avatar {
  width: 30px;
  height: 30px;
  border-radius: var(--tt-radius-full);
  background: var(--tt-primary-soft);
  color: var(--tt-primary);
  font-size: 13px;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.interest-main {
  flex: 1;
  min-width: 0;
}
.interest-name {
  font-size: 13px;
  font-weight: 700;
  color: var(--tt-ink);
}
.interest-msg {
  margin-top: 2px;
  font-size: 12px;
  color: var(--tt-text-secondary);
  line-height: 1.5;
}
.interest-time {
  font-size: 12px;
  color: var(--tt-text-muted);
  flex-shrink: 0;
}

.detail-footer {
  display: flex;
  align-items: center;
  gap: 10px;
}
.footer-hint {
  font-size: 13px;
  color: var(--tt-text-secondary);
  flex: 1;
}
.footer-actions {
  display: flex;
  gap: 8px;
}
.interest-input {
  flex: 1;
}

/* ---- 表单弹窗 ---- */
.form-body {
  max-height: 62vh;
  overflow-y: auto;
  padding-right: 6px;
}
.form-field {
  margin-bottom: 16px;
}
.form-field.grow {
  flex: 1;
  min-width: 0;
}
.form-row {
  display: flex;
  gap: 12px;
}
.form-label {
  display: block;
  margin-bottom: 6px;
  font-size: 13px;
  font-weight: 700;
  color: var(--tt-ink-soft);
}
.req {
  color: var(--tt-primary);
}
.form-divider {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 22px 0 6px;
  font-size: 13px;
  font-weight: 700;
  color: var(--tt-ink);
}
.form-divider::before,
.form-divider::after {
  content: '';
  flex: 1;
  height: 1px;
  background: var(--tt-border);
}
.form-hint {
  margin: 0 0 14px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--tt-text-secondary);
}
.link-row {
  display: flex;
  gap: 8px;
  margin-bottom: 8px;
}
.link-url {
  flex: 1;
  min-width: 0;
}
.link-remove {
  width: 32px;
  border: 1px solid var(--tt-border);
  border-radius: var(--tt-radius-sm);
  background: var(--tt-surface);
  color: var(--tt-text-secondary);
  cursor: pointer;
  flex-shrink: 0;
  transition: all var(--tt-transition-fast);
}
.link-remove:hover {
  border-color: var(--tt-danger);
  color: var(--tt-danger);
}
.link-add {
  padding: 6px 12px;
  border: 1px dashed var(--tt-border-strong);
  border-radius: var(--tt-radius-sm);
  background: none;
  color: var(--tt-text-secondary);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: all var(--tt-transition-fast);
}
.link-add:hover {
  border-color: var(--tt-primary);
  color: var(--tt-primary);
  background: var(--tt-primary-soft);
}

/* ---- 响应式 ---- */
@media (max-width: 900px) {
  .plaza-head {
    flex-direction: column;
  }
  .plaza-guest-tip {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .plaza-guest-btn {
    width: 100%;
  }
  .f-search,
  .f-dates {
    width: 100%;
  }
  .detail-grid {
    grid-template-columns: repeat(2, 1fr);
  }
  .form-row {
    flex-wrap: wrap;
  }
}
</style>

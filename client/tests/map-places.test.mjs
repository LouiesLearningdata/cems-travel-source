import test from 'node:test'
import assert from 'node:assert/strict'
import { isGeographicMapPlace, mapPlaceLabel, englishMapPlaceLabel } from '../src/utils/mapPlaces.ts'

test('dishes from old outlines and explicitly classified dining entries are not geographic stops',()=>{
 for(const name of ['苏黎世小牛肉（Zürcher Geschnetzeltes）','瑞士薯饼（Rösti）','蛋白霜配双倍奶油（Meringue avec double crème）','伯尔尼拼盘（Berner Platte）','瑞士传统火锅（Fondue）','Café Schober','Ristorante Milano'])assert.equal(isGeographicMapPlace({name,category:'attraction'}),false,name)
 assert.equal(isGeographicMapPlace({name:'Tibits',category:'food'}),false)
 assert.equal(isGeographicMapPlace({name:'Tibits',search_query:'Tibits vegetarian restaurant Zurich'}),false)
})

test('geographic attractions remain on the map even when a food term is part of the actual place name',()=>{
 for(const name of ['卢塞恩（Lucerne）','莱茵瀑布（Rheinfall）','巧克力博物馆（Chocolate Museum）','老城广场','Wildsee湖（Pizol）'])assert.equal(isGeographicMapPlace({name,category:'attraction'}),true,name)
 assert.equal(isGeographicMapPlace({name:'Chocolate Museum',search_query:'Chocolate Museum with cafe'}),true)
})

test('route labels use concise local names without replacing a lake with the region in parentheses',()=>{
 assert.equal(mapPlaceLabel('卢塞恩（Lucerne）','zh-CN'),'卢塞恩')
 assert.equal(mapPlaceLabel('卢塞恩（Lucerne）','en-US'),'Lucerne')
 assert.equal(mapPlaceLabel('Wildsee湖（Pizol）','en-US'),'Wildsee湖')
 assert.equal(mapPlaceLabel('卡佩尔桥（南入口）','zh-CN'),'卡佩尔桥（南入口）')
 assert.equal(mapPlaceLabel('A very long but specific geographic place name','en-US'),'A very long but specific geographic place name')
})

test('map overlays use supplied English names independently from interface language',()=>{
 assert.equal(englishMapPlaceLabel({name:'卢塞恩（Lucerne）'}),'Lucerne')
 assert.equal(englishMapPlaceLabel({name:'Wildsee湖（Pizol）'}),'Wildsee')
 assert.equal(englishMapPlaceLabel({name:'老城',search_query:'Lucerne Old Town'}),'Lucerne Old Town')
 assert.equal(englishMapPlaceLabel({name:'老城'},'Stop 2'),'Stop 2')
 assert.equal(englishMapPlaceLabel({name:'Chapel Bridge'}),'Chapel Bridge')
})

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { babelParse, parse, walk } from 'vue/compiler-sfc'
import { fieldScroll } from '../../src/ui/keyboard.ts'
import { nextTick, ref, shallowRef } from 'vue'
import { pageScroll } from '../../src/ui/navigation.ts'

const root = new URL('../../src/components/', import.meta.url)
const components = new Map()
const composers = ['memories/MemoryComposer', 'catches/CatchComposer']

// 从 Vue 模板读取标签和指令，保留异步加载的组件路径。
function component(name) {
  if (components.has(name)) return components.get(name)
  const url = new URL(name + '.vue', root)
  const { descriptor, errors } = parse(readFileSync(url, 'utf8'), { filename: url.pathname })
  assert.deepEqual(errors, [], name)
  const tags = []
  function visit(parent) {
    for (const node of parent.children) {
      if (!node.tag) continue
      tags.push(node)
      visit(node)
    }
  }
  visit(descriptor.template.ast)
  const imports = new Set(), calls = new Set()
  const ast = babelParse(descriptor.scriptSetup.content, { sourceType: 'module', plugins: ['typescript'] })
  walk(ast, {
    enter(node) {
      if (node.type === 'ImportDeclaration') imports.add(new URL(node.source.value, url).href)
      if (node.type !== 'CallExpression' && node.type !== 'OptionalCallExpression') return
      if (node.callee.type === 'Import') imports.add(new URL(node.arguments[0].value, url).href)
      else calls.add(node.callee.name ?? node.callee.property?.name)
    }
  })
  const result = { tags, imports, calls }
  components.set(name, result)
  return result
}

function prop(node, key) {
  return node.props.find(p => {
    if (p.name === 'on') return '@' + p.arg?.content === key
    if (p.name === 'model') return 'v-model' + (p.arg ? ':' + p.arg.content : '') === key
    return (p.name === 'bind' ? p.arg?.content : p.name) === key
  })
}

function shared(parent, path, ...required) {
  const { tags, imports } = component(parent)
  const tag = path.split('/').at(-1)
  assert.ok(imports.has(new URL(path + '.vue', root).href), parent + ' 应引入 ' + path)
  const matches = tags.filter(n => n.tag === tag)
  assert.ok(matches.length, parent + ' 应使用 ' + tag)
  for (const node of matches) {
    for (const key of required) assert.ok(prop(node, key), parent + ' 的 ' + tag + ' 缺少 ' + key)
  }
  return matches
}

test('地图与其他页面共用键盘状态，键盘高度只在应用容器计算一次', () => {
  assert.ok(component('../App').calls.has('trackKeyboard'))
  const [map] = shared('../App', '../views/MapView', 'keyboard-open')
  assert.equal(prop(map, 'keyboard-open').exp.content, 'keyboardOpen')
  const css = readFileSync(new URL('../styles/liquid-glass.css', root), 'utf8')
  assert.match(css, /html\[data-keyboard\] #app\s*\{[^}]*height:\s*var\(--viewport-height\)/)
  assert.doesNotMatch(css, /--keyboard-inset|--editor-lift/)
  for (const path of ['../App.vue', '../views/MapView.vue', '../ui/keyboard.ts']) {
    assert.doesNotMatch(readFileSync(new URL(path, root), 'utf8'), /window\.scrollTo\(|\.scrollIntoView\(/)
  }
})

test('键盘弹出和切换字段时，仅滚动被遮挡的距离，重复检查不再移动', () => {
  assert.equal(fieldScroll(120, 168, 230), 0)
  assert.equal(fieldScroll(0, 230, 230), 0)
  for (const top of [-51, -0.1, 215.2, 543]) {
    const delta = fieldScroll(top, top + 48, 230)
    assert.ok(top - delta >= 0 && top + 48 - delta <= 230)
    assert.equal(fieldScroll(top - delta, top + 48 - delta, 230), 0)
  }
  assert.equal(fieldScroll(-30, 260, 230), 0)
})

test('关联位置复用当前地图和地点搜索，两个详情入口共用选点操作', () => {
  const map = '../views/MapView'
  assert.equal(shared(map, 'map/MapCanvas', '@select', 'linking').length, 1)
  shared(map, 'map/TripDetail', '@associate')
  shared(map, 'map/AssociateOverlay', '@select', '@save', '@back', '@create')
  shared('map/AssociateOverlay', 'map/MapSearch', 'v-model:active', 'picker', '@select', '@place', '@coordinate')
  const panel = component('map/AssociateOverlay')
  assert.ok(!panel.tags.some(n => ['GlassPanel','MapCanvas','GlassSearch'].includes(n.tag)))
  assert.ok(!panel.calls.has('geocode'))
  const actions = component('map/TripDetail').tags.filter(n => prop(n, '@click')?.exp?.content === "emit('associate')")
  assert.equal(actions.length, 2)
})

test('相关地点直接列在地点首页，同组选择沿用当前列表',()=>{
  const {tags}=component('map/TripDetail')
  const home=tags.find(n=>prop(n,'class')?.value?.content.includes('dh-place-scroll'))
  const section=home.children.find(n=>n.tag==='section'&&prop(n,'aria-label')?.value?.content==='相关地点')
  assert.ok(section)
  assert.equal(prop(section,'if').exp.content,'!nearbyOpen&&(!readOnly||related.length)')
  const grid=section.children.find(n=>prop(n,'class')?.value?.content==='dh-related-grid')
  const choice=grid.children.find(n=>n.tag==='button'&&prop(n,'for'))
  assert.equal(prop(choice,'for').exp.content,'m in related')
  assert.match(prop(choice,'@click').exp.content,/emit\('select',m\)/)
  assert.ok(!tags.some(n=>prop(n,'class')?.value?.content==='dh-related-entry'))
})

test('地点首页保留六个操作，关联与到访分别处理',()=>{
  const detail=component('map/TripDetail')
  const dock=detail.tags.find(n=>prop(n,'class')?.value?.content.includes('dh-place-actions'))
  const buttons=dock.children.filter(n=>n.tag==='GlassButton')
  assert.deepEqual(buttons.map(n=>prop(n,'label').value.content),['导航','编辑标注','分享位置','关联标点','到访标记','删除标注'])
  assert.equal(prop(buttons[3],'@click').exp.content,"emit('associate')")
  assert.equal(prop(buttons[4],'@click').exp.content,'toggleVisited')
  assert.equal(prop(buttons[4],'pressed').exp.content,'visited')
  assert.equal(prop(buttons[4],'icon').exp.content,"visited?'check':'flag'")
  shared('map/TripDetail','map/NearbyAmenities','@preview','@focus')
})

test('公共相册选图调用预览，随后启动压缩', () => {
  const picker = component('CreationPhotoPicker')
  for (const name of ['inspectSelection','previewPhoto','prepare']) assert.ok(picker.calls.has(name),name)
  assert.ok(!picker.calls.has('preparePhoto'))
})

test('地图与地点选择共用一个搜索框，展开前后保留同一输入元素，无额外搜索入口', () => {
  const location = 'memories/MemoryLocationPicker'
  const search = 'map/MapSearch'
  assert.equal(shared('../views/MapView', search).length, 1)
  const maps = shared(location, search, 'v-model:active', 'picker', '@select')
  assert.equal(maps.length, 1)
  const active = prop(maps[0], 'v-model:active').exp.content
  for (const key of ['if', 'key']) assert.ok(!prop(maps[0], key)?.exp?.content.includes(active))
  const fields = shared(search, 'GlassSearch', 'v-model', '@focus', '@search')
  assert.equal(fields.length, 1)
  assert.ok(!prop(fields[0], 'if') && !prop(fields[0], 'key'))
  const row = component(search).tags.find(n => n.children.includes(fields[0]))
  const buttons = row.children.filter(n => ['button', 'GlassButton'].includes(n.tag))
  assert.equal(buttons.length, 1)
  assert.equal(prop(buttons[0], 'icon').value.content, 'close')
  const inputs = component('GlassSearch').tags.filter(n => n.tag === 'input')
  assert.equal(inputs.length, 1)
  assert.equal(prop(inputs[0], 'type').value.content, 'search')
  assert.ok(!component(search).tags.some(n => n.tag === 'input'))
  assert.ok(!component(location).tags.some(n =>
    ['input', 'GlassSearch', 'SearchOverlay'].includes(n.tag) ||
    (['button', 'GlassButton'].includes(n.tag) && /搜索/.test(n.loc.source)) ||
    prop(n, 'icon')?.value?.content === 'search' ||
    (n.tag === 'AppIcon' && prop(n, 'name')?.value?.content === 'search')))
})

test('回忆和渔获共用地点选择，传入已选标点与照片，仅渔获限制标点类型', () => {
  for (const parent of composers) {
    const [picker] = shared(parent, 'memories/MemoryLocationPicker', 'marker-id', 'photos', '@confirm', '@back')
    assert.equal(!!prop(picker, 'catch-only'), parent === 'catches/CatchComposer')
  }
  shared('memories/MemoryFilters', 'memories/MemoryLocationPicker', 'filter', '@apply')
})

test('两种编辑页向公共选图页传入已有照片，选图页调用统一的图片检查与去重方法', () => {
  for (const parent of composers) shared(parent, 'CreationPhotoPicker', 'existing-photos', '@next', '@back')
  const picker = component('CreationPhotoPicker')
  assert.ok(picker.imports.has(new URL('../ui/media.ts', root).href))
  for (const method of ['inspectSelection', 'selectionIndex', 'duplicate']) assert.ok(picker.calls.has(method), method)
})

test('回忆和渔获共用编辑页、返回按钮、文字输入与标点行，回忆保留封面选择', () => {
  for (const parent of composers) {
    const [editor] = shared(parent, 'CreationEditor', 'title', '@back', 'v-model', 'text-label', 'placeholder',
      'v-model:photos', '@add', '@remove', 'marker', '@marker')
    assert.equal(!!prop(editor, 'cover-key'), parent === 'memories/MemoryComposer')
    assert.equal(!!prop(editor, '@cover'), parent === 'memories/MemoryComposer')
    assert.ok(!component(parent).tags.some(n => ['textarea', 'CreationPhotoRail'].includes(n.tag)))
  }
  const back = shared('CreationEditor', 'GlassButton', '@click')
  assert.ok(back.some(n => prop(n, 'icon')?.value?.content === 'back'))
  const fields = component('CreationEditor').tags.filter(n => n.tag === 'textarea')
  assert.equal(fields.length, 1)
  assert.ok(prop(fields[0], 'v-model') && prop(fields[0], 'disabled'))
  assert.ok(component('CreationEditor').calls.has('photoLocations'))
})

test('公共选图页只在网格显示图片，底部保留下一步', () => {
  const { tags } = component('CreationPhotoPicker')
  assert.ok(!tags.some(n => n.tag === 'CreationPhotoRail'))
  const footer = tags.find(n => n.tag === 'footer')
  assert.doesNotMatch(footer.loc.source, /<PhotoImage|<img/)
  assert.match(footer.loc.source, /emit\('next', picked\)/)
  assert.ok(tags.some(n => n.tag === 'button' && prop(n, '@click')?.exp.content === 'toggle(photo)' && prop(n, 'aria-pressed')))
})

test('正式编辑页保留缩略图、删除、排序和大图预览', () => {
  shared('CreationEditor', 'CreationPhotoRail', 'photos', '@move', '@remove', 'allow-add', '@add', 'cover-key', '@cover')
  shared('CreationPhotoRail', 'PhotoViewer', 'photos', 'v-model:index', '@close')
})

test('编辑页缩略图允许原生横向滚动，长按和取消仍由图片栏处理', () => {
  const css = readFileSync(new URL('../styles/liquid-glass.css', root), 'utf8')
  assert.doesNotMatch(css, /\.creation-rail[^{]*\{[^}]*touch-action:\s*(?:none|pan-y\s*[;}])/)
  const rail = component('CreationPhotoRail').tags.find(n => prop(n, 'aria-label')?.value?.content === '已选图片')
  assert.ok(prop(rail, '@pointermove') && prop(rail, '@pointercancel'))
  assert.ok(!prop(rail, '@touchmove'))
})

test('一篇回忆从编辑页直接发布，地点选择与轮播使用公共组件', () => {
  shared('../views/MemoriesView', 'memories/MemoryComposer', '@publish', '@close', '@saved')
  const composer = component('memories/MemoryComposer')
  const publish = composer.tags.find(n => prop(n, 'label')?.value?.content === '发布')
  assert.equal(prop(publish, '@click').exp.content, "emit('publish', draft)")
  shared('memories/MemoryComposer','memories/MemoryPlaces','photos','@choose','@confirm')
  shared('memories/MemoryPlaces','map/MapCanvas','markers','photo-points')
  shared('memories/MemoryCard','PhotoCarousel','v-model:index')
  assert.ok(!composer.tags.some(n => prop(n,'label')?.value?.content === '下一组'))
  assert.equal(component('../views/MemoriesView').tags.filter(n => n.tag === 'progress').length, 1)
})

test('回忆和渔获筛选共用日期选择器', () => {
  for (const parent of ['memories/MemoryFilters', 'catches/CatchFilters']) {
    shared(parent, 'DateRangePicker', 'value', 'dates', '@back', '@apply')
  }
})

test('回忆图版和单列共用帖子与筛选，回忆类型沿用公共单选页', () => {
  const [home, secondary] = shared('../views/MemoriesView', 'memories/MemoryTimeline')
  assert.equal(prop(home, 'board').exp.content, 'board')
  assert.equal(prop(secondary, 'board'), undefined)
  assert.ok(prop(home, '@board-detail'))
  const [scope] = shared('memories/MemoryFilters', 'FilterChoices', 'single', 'choices', '@back', '@done')
  assert.equal(prop(scope, 'title').value.content, '回忆类型')
  assert.ok(component('memories/MemoryTimeline').calls.has('memoryBoard'))
  const photos = shared('memories/MemoryTimeline', 'PhotoImage', 'variant')
  assert.ok(photos.some(node => prop(node, 'photo').exp.content.includes('media_id: photo.id')))
  assert.ok(photos.every(node => prop(node, 'variant').value.content === 'thumb'))
  const sheets = shared('../views/MemoriesView', 'IosBottomSheet', '@close')
  assert.ok(sheets.some(node => prop(node, 'label').value?.content === '排序'))
})

test('仅普通回忆首页关闭单击查看，保留轮播和长按菜单', () => {
  const feeds = shared('../views/MemoriesView', 'memories/MemoryTimeline')
  const home = feeds.find(n => prop(n, 'mode').value?.content === 'home')
  assert.equal(prop(home, 'disable-view').exp.content, '!sourceMarker && !sourcePost')
  for (const feed of [...feeds.filter(n => n !== home), ...shared('../views/MapView', 'memories/MemoryTimeline')]) {
    assert.equal(prop(feed, 'disable-view'), undefined)
  }
  const [card] = shared('memories/MemoryTimeline', 'memories/MemoryCard', '@actions', '@view')
  const [carousel] = shared('memories/MemoryCard', 'PhotoCarousel', '@actions', '@view')
  for (const node of [card, carousel]) assert.equal(prop(node, 'disable-view').exp.content, 'disableView')
  const area = component('PhotoCarousel').tags.find(n => prop(n, '@pointerup'))
  assert.equal(prop(area, 'role').exp.content, "disableView ? 'group' : 'button'")
})

test('回忆和渔获共用照片轮播、大图、操作和照片信息', () => {
  for (const parent of ['memories/MemoryCard', 'catches/CatchDetail']) {
    shared(parent, 'PhotoCarousel', 'photos', '@view', '@actions')
  }
  for (const parent of ['../views/MemoriesView', 'catches/CatchDetail']) {
    shared(parent, 'PhotoViewer', 'photos', 'v-model:index', '@close')
    shared(parent, 'PhotoActionSheet', 'actions', '@choose', '@close')
    shared(parent, 'PhotoInfoSheet', 'photo', 'index', '@close')
  }
  const sheets = shared('catches/CatchDetail', 'PhotoActionSheet', 'without-photo', 'deletion')
  assert.equal(sheets.length, 1)
  const [carousel] = shared('catches/CatchDetail', 'PhotoCarousel', '@view', '@actions')
  assert.ok(carousel.children.some(n => n.props?.some(p => p.name === 'slot' && p.arg?.content === 'empty')))
  const photoArea = component('PhotoCarousel').tags.find(n => prop(n, '@pointerdown'))
  assert.equal(prop(photoArea, '@touchmove').exp.content, 'touchMove')
  assert.match(prop(photoArea, '@touchend').exp.content, /cancelable && \$event\.preventDefault\(\)/)
  assert.ok(component('PhotoCarousel').calls.has('slideAxis'))
})

test('照片长按菜单在遮罩关闭和按钮操作前检查本次按下与取消事件', () => {
  for (const parent of ['catches/CatchDetail', 'equipment/EquipmentDetail', '../views/MemoriesView']) {
    shared(parent, 'PhotoActionSheet', '@choose', '@close')
  }
  const [sheet] = shared('PhotoActionSheet', 'IosBottomSheet', '@pointerdown', '@pointercancel', '@click')
  for (const event of ['@pointerdown', '@pointercancel', '@click']) {
    assert.ok(prop(sheet, event).modifiers.some(m => m.content === 'capture'), event)
  }
  assert.ok(component('PhotoActionSheet').calls.has('stopImmediatePropagation'))
})

test('长按图片及公共菜单按钮不选中文字，正文与输入框不受限制', () => {
  const css = readFileSync(new URL('../styles/liquid-glass.css', root), 'utf8')
  const controls = css.match(/:where\(button, [^)]+\)\s*\{([^}]+)\}/)
  assert.ok(controls)
  assert.match(controls[0], /\[role="button"\]/)
  assert.match(controls[0], /\.photo-image/)
  assert.doesNotMatch(controls[0], /input|textarea|\.memory-text|\.catch-note/)
  assert.match(controls[1], /-webkit-user-select:\s*none/)
  assert.match(controls[1], /-webkit-touch-callout:\s*none/)
  assert.match(controls[1], /\suser-select:\s*none/)
})

test('各主页面右上角的更多按钮只打开全局菜单，单条详情不增加更多按钮', () => {
  const ellipsis = page => component(page).tags.filter(n => prop(n,'icon')?.value?.content === 'ellipsis')
  for (const page of ['TrailsView','EquipmentView','MemoriesView','MapView']) {
    const buttons = ellipsis('../views/'+page)
    assert.equal(buttons.length, 1, page)
    assert.equal(prop(buttons[0],'label').value.content, '菜单')
    assert.ok(prop(buttons[0],'@click').exp.content.endsWith("emit('menu')"))
  }
  for (const name of ['catches/CatchDetail','equipment/EquipmentDetail','map/TripDetail']) {
    assert.equal(ellipsis(name).length, 0)
  }
  shared('../App', 'GlobalMenuSheet', 'open', '@close')
  const menu = component('GlobalMenuSheet').tags
  const header = menu.find(n => prop(n, 'slot')?.arg?.content === 'header')
  assert.doesNotMatch(header.loc.source, /绿色营地/)
  assert.ok(menu.some(n => prop(n, 'class')?.value?.content === 'gm-profile-title' && n.children[0].content === '绿色营地'))
})

test('地图详情和渔获标点简介共用标点标题', () => {
  shared('map/TripDetail', 'map/MarkerHeading', 'title', 'color')
  const headings = shared('catches/CatchDetail', 'map/MarkerHeading', 'title')
  assert.ok(headings.some(n => prop(n, 'color')))
})

test('渔获选择沿用图鉴鱼种卡片和渔获页的滑动切换控件', () => {
  const picker = 'catches/CatchChoicePicker'
  shared('../views/CatchesView', '../views/SpeciesView', 'catches-by-species', 'loading', '@count')
  shared('../views/SpeciesView', 'catches/SpeciesCard', 'species', 'count', '@open')
  for (const page of ['../views/SpeciesView', 'catches/CatchFilters']) {
    assert.ok(component(page).calls.has('filterAtlas'))
  }
  shared(picker, 'catches/SpeciesCard', 'species', 'selected', '@open')
  assert.ok(component(picker).calls.has('rankedSpecies'))
  assert.ok(!component(picker).calls.has('filterAtlas'))
  for (const parent of [picker, '../views/CatchesView']) shared(parent, 'SlidingTabs', 'v-model', 'options')
})

test('顶部双分段和底部主导航复用同一个拖动手势，快捷区沿用原分页控件', () => {
  for (const name of ['IosTabBar', 'SlidingTabs']) {
    const {imports, calls} = component(name)
    assert.ok(imports.has(new URL('../ui/useTabGesture.ts', root).href))
    assert.ok(calls.has('useTabGesture'))
  }
  shared('../App', 'PageBar', 'if', 'page', 'total', 'page-size', '@update:page')
  shared('../App', 'IosTabBar', 'has-tray', 'tray-items', '@toggle-tray', '@set-tray')
  for (const name of ['../App', '../views/CatchesView', 'PageBar']) assert.ok(component(name).calls.has('pageCount'))
  const pager = component('PageBar')
  assert.ok(pager.calls.has('pageStep'))
  const strip = pager.tags.find(n => prop(n, 'class')?.value?.content === 'page-strip')
  const scroller = strip.children.find(n => n.tag && prop(n, 'class')?.value?.content === 'page-strip-scroll')
  const pageButton = scroller.children.find(n => n.tag === 'button')
  for (const event of ['@click', '@pointerup']) assert.equal(prop(pageButton, event).exp.content, 'advanceTo(n, $event)')
  assert.ok(prop(pageButton, 'aria-hidden'))
  assert.ok(prop(pageButton, 'tabindex'))
  assert.ok(prop(scroller, '@scroll'))
  const lenses = strip.children.filter(n => n.tag && prop(n, 'class')?.value?.content === 'is-current')
  assert.equal(lenses.length, 1, '分页区应有一个独立于滚动列表的固定透镜')
  assert.ok(!prop(lenses[0], 'for'))
  for (const name of ['memories/MemoryFilters', 'catches/CatchFilters']) shared(name, 'FilterMenu', 'options', '@apply')
  for (const name of ['../views/CatchesView', '../views/SpeciesView']) shared(name, 'SearchOverlay', 'v-model', 'open')
})

test('管理分组和管理角色共用筛选列表的行样式与箭头', () => {
  for (const parent of ['map/GroupListOverlay', 'equipment/EquipmentFilters']) {
    shared(parent, 'FilterMenu', 'manage-label', '@manage')
  }
  const rows = component('FilterMenu').tags.filter(n => n.tag === 'button' && prop(n, 'class')?.value.content === 'memory-filter-row')
  assert.equal(rows.length, 2)
  assert.ok(rows.some(n => prop(n, 'if')?.exp.content === 'manageLabel'))
  for (const row of rows) assert.ok(row.children.some(n => n.tag === 'AppIcon' && prop(n, 'name')?.value.content === 'back'))
})

test('管理、添加和编辑角色沿用装备筛选的全屏布局', () => {
  const panels = shared('equipment/EquipmentFilters', 'GlassPanel', 'title', '@back')
  assert.equal(panels.length, 2)
  for (const panel of panels) assert.equal(prop(panel, 'class')?.value.content, 'memory-options')
  const css = readFileSync(new URL('../styles/liquid-glass.css', root), 'utf8')
  assert.match(css, /\.memory-options\s*\{[^}]*position:\s*absolute;\s*inset:\s*0;/)
})

test('装备与渔获共用角色列表、添加入口和写入接口，只有装备可选佚名', () => {
  const picker = 'equipment/OwnerChoice'
  const form = 'equipment/OwnerCreator'
  for (const name of ['equipment/EquipmentEditor', 'catches/CatchChoicePicker']) {
    const [choice] = shared(name, picker, 'owners', 'initial', '@created', '@back', '@confirm')
    assert.equal(!!prop(choice, 'allow-anonymous'), name === 'equipment/EquipmentEditor')
  }
  shared(picker, 'equipment/EquipmentChoice', 'options', 'initial', 'busy', '@confirm', '@back')
  const [creator] = shared(picker, form, 'cancellable', '@created', '@busy', '@cancel')
  assert.equal(prop(creator, 'if').exp.content, 'adding')
  assert.ok(component(picker).tags.some(n => n.tag === 'button' && prop(n, 'else') && prop(n, '@click') && n.children[0].content === '添加角色'))
  shared('equipment/EquipmentFilters', form, 'owner', '@created', '@busy')
  shared('catches/CatchComposer', 'catches/CatchChoicePicker', 'owners', '@owner-created', '@confirm')
  const { calls, imports } = component(form)
  assert.ok(imports.has(new URL('../equipment/api.ts', root).href))
  assert.ok(calls.has('equipmentWrites') && calls.has('owner'))
})

test('装备、渔获和钓组按入口共用装备库、搜索、卡片及筛选', () => {
  const home = '../views/EquipmentView', library = 'equipment/EquipmentLibrary'
  shared(home, 'SlidingTabs', 'v-model', 'options')
  shared(home, 'SearchOverlay', 'open', 'v-model', '@close')
  shared(home, library, 'kind', 'scope', '@choose')
  shared(home, 'equipment/EquipmentFilters', 'scope', '@apply', '@back')
  for (const parent of ['equipment/RigSlotPicker', 'catches/CatchChoicePicker']) {
    shared(parent, 'SlidingTabs', 'v-model', 'options')
    shared(parent, library, 'kind', 'selected', '@choose')
  }
  shared(library, 'GlassSearch', 'v-model')
  shared(library, 'equipment/EquipmentCard', 'item', '@open')
  const lists = component(home).tags.filter(n => n.tag === 'EquipmentLibrary' && prop(n, 'mode')?.value?.content === 'list')
  assert.equal(lists.length, 1)
  for (const key of ['v-model:page', '@tray', '@count', 'page-tray-open']) assert.ok(prop(lists[0], key), key)
  shared('../App', home, '@paging', '@tray', 'page-tray-open')
  shared('../App', '../views/TrailsView', '@open-marker', '@open-equipment', '@chrome-hidden')
  assert.ok(!component(library).tags.some(n => n.tag === 'PageBar'))
  for (const name of [library, '../views/CatchesView']) assert.ok(component(name).calls.has('pageScroll'))
  for (const parent of ['equipment/EquipmentFilters','catches/CatchFilters']) {
    shared(parent, 'FilterMenu', '@apply', '@reset', '@back')
    shared(parent, 'FilterChoices', 'choices', 'counts', '@back', '@done')
  }
})

test('列表到底时仅在展开后预留页码高度，收展引起的滚动不重复切换分页', async () => {
  const open = ref(false), actions = []
  const el = {clientHeight: 600, scrollHeight: 1000, top: 400,
    get scrollTop() { return Math.min(this.top, this.scrollHeight - this.clientHeight) },
    set scrollTop(value) { this.top = Math.min(value, this.scrollHeight - this.clientHeight) }
  }
  const scroll = pageScroll(shallowRef(el), () => open.value, value => actions.push(value))
  assert.equal(scroll.style['--page-space'], '0px')
  for (const expanded of [true, false]) {
    open.value = expanded
    await nextTick()
    const space = expanded ? 44 : 0
    assert.equal(scroll.style['--page-space'], space + 'px')
    el.scrollHeight = 1000 + space
    await nextTick()
    assert.equal(el.scrollTop, 400 + space)
    scroll.track()
    assert.deepEqual(actions, [])
  }
  el.scrollTop = 370
  scroll.track()
  assert.deepEqual(actions, [true])
  scroll.toTop()
  assert.equal(el.scrollTop, 0)
})

test('单件装备和钓组沿用创建、照片、状态日期以及详情公共控件', () => {
  const editor = 'equipment/EquipmentEditor', detail = 'equipment/EquipmentDetail'
  shared(editor, 'CreationEditor', 'v-model:photos', '@add', '@remove', '@back')
  shared(editor, 'CreationPhotoPicker', 'title', '@back')
  for (const parent of [editor, 'equipment/EquipmentStatusEditor']) {
    shared(parent, 'CreationDate', 'v-model')
    shared(parent, 'CreationField', 'label')
  }
  for (const name of ['PhotoCarousel','PhotoViewer']) {
    shared(detail, name, 'photos', 'v-model:index')
    shared(name, 'PhotoThumbnails', 'photos', 'index', '@select')
  }
  shared(detail, 'PhotoActionSheet', 'actions')
  shared(detail, 'PhotoInfoSheet', 'photo')
  shared(detail, 'SlidingTabs', 'v-model')
  shared('../views/EquipmentView', detail, '@open-trails')
  shared('../views/TrailsView', 'memories/MemoryCard', 'post')
})

test('地图左上角沿用全屏筛选、二级选项和分组管理', () => {
  const [source, browse] = shared('../views/MapView', 'SourceHeader', 'total', 'title', 'subtitle', '@back')
  assert.ok(!prop(source, '@filter'))
  assert.ok(prop(browse, '@filter'))
  const parent = 'map/GroupListOverlay'
  shared('../views/MapView', parent, 'value', '@apply', '@back', '@create', '@rename', '@remove')
  shared(parent, 'FilterMenu', 'options', 'action', '@open', '@apply', '@reset', '@back')
  shared(parent, 'FilterChoices', 'choices', 'counts', 'single', '@back', '@done')
  shared(parent, 'GlassPanel', '@back', '@done')
  assert.ok(!component(parent).tags.some(n => n.tag === 'IosBottomSheet'))
})

test('地图关联结果共用返回与信息控件', () => {
  for (const parent of ['../views/MemoriesView','../views/CatchesView','../views/EquipmentView']) {
    shared(parent, 'SourceHeader', 'total', 'title', 'subtitle', '@back', '@filter')
  }
  shared('SourceHeader', 'GlassButton', 'label', '@click')
})

test('标点四类业务共用预览与查看器，只开放预览和查看更多', () => {
  const preview = 'map/MarkerPreview'
  assert.equal(shared('map/TripDetail', preview, 'tab', 'scope', 'refresh', 'active', '@view', '@more').length, 1)
  shared(preview, 'PhotoImage', 'photo')
  shared('map/TripDetail','PhotoViewer','photos','@close')
  for (const name of [preview,'map/TripDetail']) {
    const {tags} = component(name)
    assert.ok(!tags.some(n => ['UsagePicker','UsageEditor','CatchEditor','CreationEditor','PhotoActionSheet'].includes(n.tag)))
  }
})

test('图片共用按需加载，列表和相邻照片使用缩略图', () => {
  for (const name of ['PhotoImage', 'MediaCard', 'VisualPickerSheet', 'catches/SpeciesCard', 'catches/SpeciesDetail', 'map/CatchEditor']) {
    const images = component(name).tags.filter(node => node.tag === 'img')
    assert.ok(images.length && images.every(node => prop(node, 'image-src') && !prop(node, 'src')), name)
  }
  for (const name of ['map/MapSearch', 'map/PhotoImportSheet', 'catches/SpeciesDetail', 'equipment/EquipmentCard', 'PhotoThumbnails', 'MediaLibrarySheet']) {
    for (const node of shared(name, 'PhotoImage', 'variant')) assert.equal(prop(node, 'variant').value.content, 'thumb')
  }
  shared('memories/MemoryCard', 'PhotoCarousel', 'progressive')
  const slides = shared('PhotoCarousel', 'PhotoImage', 'variant')
  for (const slide of slides) assert.doesNotMatch(prop(slide, 'if').exp.content, /\|\|/)
  shared('PhotoViewer', 'PhotoImage', 'variant')
})

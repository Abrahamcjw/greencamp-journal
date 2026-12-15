// P4-1 / P4-2: Preset Chinese freshwater fish field guide (淡水鱼图鉴, 36 species).

export interface PresetSpecies {
  id: string
  name: string
  latin: string
  family: string
  familyLatin: string
  aliases: string[]
  image: string // /atlas/<id>.webp
  layer: string
  habitat: string
  lures: string
  typicalSize: string
  description: string
}

export const presetSpecies: readonly PresetSpecies[] = [
  {
    id: 'culter-alburnus',
    name: '翘嘴鲌',
    latin: 'Culter alburnus',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['翘嘴', '白鱼', '大白鱼', '翘嘴巴', '翘壳'],
    image: '/atlas/culter-alburnus.webp',
    layer: '中上层',
    habitat: '大中型水库、湖泊及江河开阔亮水区，喜在进出水口与深浅交界追逐表层小鱼',
    lures: '亮片、米诺、铅笔、VIB、沉水铅笔',
    typicalSize: '25 – 70 cm',
    description: '体长侧扁呈银白色，下颌上翘，性凶猛善跳跃，晨昏窗口期常在水面炸水捕食。'
  },
  {
    id: 'micropterus-salmoides',
    name: '大口黑鲈',
    latin: 'Micropterus salmoides',
    family: '太阳鱼科',
    familyLatin: 'Centrarchidae',
    aliases: ['鲈鱼', '加州鲈', '大口鲈', '黑鲈'],
    image: '/atlas/micropterus-salmoides.webp',
    layer: '全水层 / 障碍区',
    habitat: '湖泊、水库、池塘岸线、倒木、水草与岩礁等结构障碍附近伏击',
    lures: '德州软虫、无铅软虫、复合亮片、摇滚胖子、米诺',
    typicalSize: '25 – 50 cm',
    description: '口裂宽大超过眼后缘，体侧具明显暗色纵带，咬口干脆爆发力强，是经典路亚对象鱼。'
  },
  {
    id: 'siniperca-chuatsi',
    name: '鳜鱼',
    latin: 'Siniperca chuatsi',
    family: '鳜科',
    familyLatin: 'Sinipercidae',
    aliases: ['鳜', '桂鱼', '鳌花', '季花鱼', '桂花鱼'],
    image: '/atlas/siniperca-chuatsi.webp',
    layer: '底层 / 乱石结构',
    habitat: '水流平缓的石缝、堤坝脚、涵洞及水草茂密的岸边硬底结构区',
    lures: '铅头钩配T尾、德州钓组、倒钓、深潜米诺',
    typicalSize: '20 – 45 cm',
    description: '体侧具不规则暗褐色斑块，背鳍硬棘发达，夜行性显著，贴底慢跳极易激发伏击。'
  },
  {
    id: 'channa-argus',
    name: '乌鳢',
    latin: 'Channa argus',
    family: '鳢科',
    familyLatin: 'Channidae',
    aliases: ['黑鱼', '财鱼', '生鱼', '蛇头鱼', '乌鱼'],
    image: '/atlas/channa-argus.webp',
    layer: '重草区 / 浅滩表层',
    habitat: '荷塘、菱角荡、浮萍及芦苇丛等水草茂密静水浅滩与河湾',
    lures: '雷蛙、软虫无铅、复合亮片、波爬',
    typicalSize: '30 – 75 cm',
    description: '头扁似蛇、体背黑褐具花斑，具辅助呼吸器官耐低氧，水面炸雷蛙视觉冲击极强。'
  },
  {
    id: 'hemiculter-leucisculus',
    name: '餐条',
    latin: 'Hemiculter leucisculus',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['䱗', '白条', '䱗条', '白鲦', '青鳞子'],
    image: '/atlas/hemiculter-leucisculus.webp',
    layer: '表层 / 中上层',
    habitat: '几乎遍布所有江河、湖泊、溪流与公园水面，喜集群游弋',
    lures: '1–3g 瓜子亮片、微物米诺、飞蝇助投',
    typicalSize: '10 – 20 cm',
    description: '体细长银亮、泳速敏捷，微物路亚入门与解毒首选，轻口连竿乐趣十足。'
  },
  {
    id: 'opsariichthys-bidens',
    name: '马口鱼',
    latin: 'Opsariichthys bidens',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['马口', '山鳡', '桃花鱼', '宽口'],
    image: '/atlas/opsariichthys-bidens.webp',
    layer: '溪流中上层',
    habitat: '水质清澈、含氧量高的山涧溪流急滩、砾石底质与回水湾',
    lures: '2–5g 旋转亮片、瓜子亮片、微物沉水米诺',
    typicalSize: '12 – 22 cm',
    description: '口裂大呈凹凸吻，繁殖期雄鱼体侧显现绚丽蓝红婚姻色，溪流微物最具代表性鱼种。'
  },
  {
    id: 'chanodichthys-mongolicus',
    name: '蒙古鲌',
    latin: 'Chanodichthys mongolicus',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['红尾', '红梢', '蒙古红鲌', '黄尾'],
    image: '/atlas/chanodichthys-mongolicus.webp',
    layer: '中层 / 流水区',
    habitat: '江河主流回水湾、入水口及大型水库深浅交界缓流处',
    lures: '亮片、VIB、铁板、米诺',
    typicalSize: '20 – 45 cm',
    description: '尾鳍下叶呈鲜明橘红色，爆发力与中鱼洗鳃感极佳，常成群巡游捕食。'
  },
  {
    id: 'chanodichthys-dabryi',
    name: '青梢红鲌',
    latin: 'Chanodichthys dabryi',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['青稍', '青梢', '达氏鲌'],
    image: '/atlas/chanodichthys-dabryi.webp',
    layer: '中上层 / 缓流集群',
    habitat: '江河水系及连通湖泊、水库的缓流与小鱼聚集区',
    lures: '3–7g 亮片、小VIB、细长米诺',
    typicalSize: '18 – 35 cm',
    description: '体背青灰微透银蓝，性情活跃喜集群追饵，轻装备作钓手感清脆。'
  },
  {
    id: 'elopichthys-bambusa',
    name: '鱤鱼',
    latin: 'Elopichthys bambusa',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['鳡', '水老虎', '竿鱼', '黄钻', '黄颊鱼'],
    image: '/atlas/elopichthys-bambusa.webp',
    layer: '中上层开阔水域',
    habitat: '大型江河干流、通江湖泊及大水库深水亮水区与洄游通道',
    lures: '重型亮片、大米诺、重型铁板、铅笔',
    typicalSize: '50 – 130 cm',
    description: '淡水顶级掠食者，体呈长圆筒形、颊部金黄，冲刺速度极快、拉力惊人。'
  },
  {
    id: 'spinibarbus-hollandi',
    name: '光倒刺鲃',
    latin: 'Spinibarbus hollandi',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['军鱼', '光鱼', '倒刺鲃', '何氏棘鲃'],
    image: '/atlas/spinibarbus-hollandi.webp',
    layer: '急流中下层',
    habitat: '南方山区清澈溪河急滩、深潭乱石与电站出水口',
    lures: '微物米诺、旋转亮片、小胖子、软虫',
    typicalSize: '20 – 50 cm',
    description: '鳞片厚大泛青铜光泽，在急流中爆发力极强，有「溪流王者」之称。'
  },
  {
    id: 'zacco-platypus',
    name: '宽鳍鱲',
    latin: 'Zacco platypus',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['溪哥', '宽鳍', '桃花鱼', '青猫'],
    image: '/atlas/zacco-platypus.webp',
    layer: '溪流表层',
    habitat: '清澈见底的浅滩卵石溪流，喜集群在水流平缓处觅食',
    lures: '1–2.5g 亮片、微物旋转亮片、毛钩',
    typicalSize: '10 – 18 cm',
    description: '雄鱼繁殖期臀鳍宽大、体侧具炫目蓝紫与粉红竖纹，观赏与溪流微物兼具。'
  },
  {
    id: 'oreochromis-niloticus',
    name: '尼罗罗非鱼',
    latin: 'Oreochromis niloticus',
    family: '慈鲷科',
    familyLatin: 'Cichlidae',
    aliases: ['罗非', '罗非鱼', '非洲鲫鱼', '福寿鱼', '吴郭鱼'],
    image: '/atlas/oreochromis-niloticus.webp',
    layer: '中下层浅水区',
    habitat: '华南及温暖水域河道、水库浅湾与水草边缘',
    lures: '微小亮片、小卷尾软虫、倒钓、微物VIB',
    typicalSize: '18 – 38 cm',
    description: '体高侧扁、尾鳍具清晰垂直暗纹，护巢期领地意识极强，中鱼后侧身顶水力道大。'
  },
  {
    id: 'oncorhynchus-mykiss',
    name: '虹鳟',
    latin: 'Oncorhynchus mykiss',
    family: '鲑科',
    familyLatin: 'Salmonidae',
    aliases: ['硬头鳟', '虹鲑', '虹鳟鱼', '三文鳟'],
    image: '/atlas/oncorhynchus-mykiss.webp',
    layer: '冷水溪流 / 管理钓场',
    habitat: '低温高溶氧山溪、冷水水库及路亚管理钓场',
    lures: '1.5–4g 单钩管理场亮片、微物米诺、小摇滚',
    typicalSize: '25 – 55 cm',
    description: '体侧贯通玫瑰红色虹彩纵带，背与尾鳍密布黑点，耐力持久、跃水频频。'
  },
  {
    id: 'silurus-asotus',
    name: '鲇鱼',
    latin: 'Silurus asotus',
    family: '鲇科',
    familyLatin: 'Siluridae',
    aliases: ['鲇', '土鲇', '溪鲇', '花鲇', '鲶鱼'],
    image: '/atlas/silurus-asotus.webp',
    layer: '底层 / 暗礁深坑',
    habitat: '池塘、湖泊、江河与溪流底层，白天藏于石缝、水草或深坑，夜间活跃',
    lures: '铅头钩软虫、深潜摇滚、VIB、噪音水面饵',
    typicalSize: '25 – 60 cm',
    description: '无鳞体滑、口宽须长，夜行性底层掠食鱼，阴雨浑水期贴底慢搜咬口极猛。'
  },
  {
    id: 'tachysurus-fulvidraco',
    name: '黄颡鱼',
    latin: 'Tachysurus fulvidraco',
    family: '鲿科',
    familyLatin: 'Bagridae',
    aliases: ['黄辣丁', '嘎牙子', '昂刺鱼', '黄骨鱼', '黄姑'],
    image: '/atlas/tachysurus-fulvidraco.webp',
    layer: '底层 / 近岸静水',
    habitat: '江河、湖泊与水库的底层泥沙、石岸与近岸缓流区',
    lures: '微型铅头钩软虫、德州小虾、微物倒钓',
    typicalSize: '12 – 25 cm',
    description: '体表金黄带暗斑，背鳍与胸鳍具硬棘，傍晚至夜间贴底觅食，小软虫常有惊喜。'
  },
  {
    id: 'cyprinus-carpio',
    name: '鲤鱼',
    latin: 'Cyprinus carpio',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['鲤', '红鲤', '镜鲤', '拐子'],
    image: '/atlas/cyprinus-carpio.webp',
    layer: '中下层 / 泥沙底',
    habitat: '广泛栖息于湖泊、水库、池塘与河流，喜泥底或泥沙底浅滩',
    lures: '微物卷尾软虫、毛钩、小亮片慢拖',
    typicalSize: '30 – 70 cm',
    description: '吻部具两对须，体型浑厚有力，春季浅滩产卵及秋季育肥期耐力惊人。'
  },
  {
    id: 'carassius-auratus',
    name: '鲫鱼',
    latin: 'Carassius auratus',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['鲫', '土鲫', '鲋鱼', '鲫瓜子'],
    image: '/atlas/carassius-auratus.webp',
    layer: '中下层 / 草边缓流',
    habitat: '湖泊、池塘、沟渠与河流缓流草边，耐低氧且分布极广',
    lures: '0.5–1.5g 微物亮片、微型软虫、助投毛钩',
    typicalSize: '12 – 28 cm',
    description: '体侧扁银灰或淡金，无口须，杂食偏底栖，冬季低温仍保持一定开口活性。'
  },
  {
    id: 'ctenopharyngodon-idella',
    name: '草鱼',
    latin: 'Ctenopharyngodon idella',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['鲩鱼', '草鲩', '油鲩', '鯶子'],
    image: '/atlas/ctenopharyngodon-idella.webp',
    layer: '中下层 / 水草岸边',
    habitat: '江河、湖泊和水库的中下层，常在水草与芦苇丰富的岸边巡游',
    lures: '浮水昆虫饵、毛钩、慢速微物亮片',
    typicalSize: '40 – 90 cm',
    description: '体呈长筒形、青黄带网状鳞纹，性警觉、受惊后爆发冲刺力极强。'
  },
  {
    id: 'mylopharyngodon-piceus',
    name: '青鱼',
    latin: 'Mylopharyngodon piceus',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['螺蛳青', '乌青', '青鲩', '黑鲩'],
    image: '/atlas/mylopharyngodon-piceus.webp',
    layer: '深水底层 / 硬底',
    habitat: '大中型江河、湖泊和水库的深水硬底及螺贝丰富水域',
    lures: '拟螺贝/小虾软饵、重型底跳铅头钩',
    typicalSize: '50 – 120 cm',
    description: '体背青黑、咽齿粗壮善碾压螺蛳，属淡水巨物级鱼种，中鱼后沉稳巨力。'
  },
  {
    id: 'hypophthalmichthys-molitrix',
    name: '鲢鱼',
    latin: 'Hypophthalmichthys molitrix',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['鲢', '白鲢', '跳鲢', '鲢子'],
    image: '/atlas/hypophthalmichthys-molitrix.webp',
    layer: '中上层 / 开阔肥水',
    habitat: '江河、湖泊和水库的中上层开阔水域，喜肥水成群巡游',
    lures: '滤食性鱼类，偶见亮片或铁板窗口期撞口',
    typicalSize: '35 – 80 cm',
    description: '体银白、头较大、眼位偏低，善受惊跃出水面，俗称「跳鲢」。'
  },
  {
    id: 'hypophthalmichthys-nobilis',
    name: '鳙鱼',
    latin: 'Hypophthalmichthys nobilis',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['鳙', '花鲢', '胖头鱼', '大头鱼', '黑鲢'],
    image: '/atlas/hypophthalmichthys-nobilis.webp',
    layer: '中上层 / 开阔深水',
    habitat: '大中型水库与湖泊开阔深水区中上层',
    lures: '滤食性鱼类，偶见大亮片窗口期误咬',
    typicalSize: '40 – 95 cm',
    description: '头大占体长近三分之一，体侧具不规则暗褐色云斑，性情温顺但体型硕大。'
  },
  {
    id: 'parabramis-pekinensis',
    name: '长春鳊',
    latin: 'Parabramis pekinensis',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['鳊', '鳊鱼', '鳊花', '武昌鱼', '长身鳊'],
    image: '/atlas/parabramis-pekinensis.webp',
    layer: '中下层 / 缓流水草',
    habitat: '江河、湖泊和水库的中下层缓流与水草丰茂水域',
    lures: '1.5–3g 微物亮片、微型米诺、软虫',
    typicalSize: '20 – 40 cm',
    description: '体高侧扁呈菱形、腹棱发达，中鱼后借宽体侧身兜水手感十足。'
  },
  {
    id: 'squaliobarbus-curriculus',
    name: '赤眼鳟',
    latin: 'Squaliobarbus curriculus',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['红眼', '红眼鱼', '醉角眼', '野草鱼'],
    image: '/atlas/squaliobarbus-curriculus.webp',
    layer: '中上层 / 岸边缓流',
    habitat: '江河、湖泊的缓流岸边、水草与石砾浅滩区',
    lures: '2–5g 亮片、小波爬、浮水昆虫饵、微物米诺',
    typicalSize: '20 – 45 cm',
    description: '眼眶上缘具鲜明红斑，游速迅捷、常在水面抢食落水昆虫，是南方热门路亚对象鱼。'
  },
  {
    id: 'cirrhinus-molitorella',
    name: '鲮鱼',
    latin: 'Cirrhinus molitorella',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['鲮', '土鲮', '雪鲮', '鲮公'],
    image: '/atlas/cirrhinus-molitorella.webp',
    layer: '中下层 / 温暖缓流',
    habitat: '华南温暖江河、水库与池塘缓流泥沙底水域',
    lures: '微物亮片、小毛钩、微型软虫',
    typicalSize: '15 – 32 cm',
    description: '胸鳍上方具蓝绿色菱形斑块，性喜温暖水流，中鱼冲刺迅猛。'
  },
  {
    id: 'lateolabrax-maculatus',
    name: '花鲈',
    latin: 'Lateolabrax maculatus',
    family: '花鲈科',
    familyLatin: 'Lateolabraxidae',
    aliases: ['七星鲈', '海鲈', '寨花', '中国花鲈'],
    image: '/atlas/lateolabrax-maculatus.webp',
    layer: '河口 / 感潮江河全水层',
    habitat: '近海、河口及感潮淡水江河下游，喜水流通畅、桥墩与闸口回水区',
    lures: '米诺、VIB、铅头钩软虫、波爬、沉水铅笔',
    typicalSize: '30 – 80 cm',
    description: '体背及背鳍散布清晰黑色圆斑，广盐性善溯河入淡，潮水窗口期洗鳃爆发力极强。'
  },
  {
    id: 'siniperca-scherzeri',
    name: '斑鳜',
    latin: 'Siniperca scherzeri',
    family: '鳜科',
    familyLatin: 'Sinipercidae',
    aliases: ['花鳜', '豹纹鳜', '石桂鱼'],
    image: '/atlas/siniperca-scherzeri.webp',
    layer: '底层 / 溪河乱石结构',
    habitat: '清澈流水的溪河、水库石堆、深潭与岸边乱石缝隙',
    lures: '铅头钩小T尾、德州软虫、倒钓、小深潜米诺',
    typicalSize: '18 – 38 cm',
    description: '体侧密布深褐色豹纹圆斑，较翘嘴鳜更喜清澈流水与乱石区，咬口干脆。'
  },
  {
    id: 'siniperca-knerii',
    name: '大眼鳜',
    latin: 'Siniperca knerii',
    family: '鳜科',
    familyLatin: 'Sinipercidae',
    aliases: ['大眼桂鱼', '大眼鳜鱼'],
    image: '/atlas/siniperca-knerii.webp',
    layer: '底层 / 缓流结构',
    habitat: '华南及长江以南河流水系中具水下结构的缓流区',
    lures: '铅头钩软虫、倒钓、德州钓组',
    typicalSize: '18 – 35 cm',
    description: '眼径显著偏大，体侧斑纹较浅而规则，夜视捕食能力出众。'
  },
  {
    id: 'esox-reichertii',
    name: '黑斑狗鱼',
    latin: 'Esox reichertii',
    family: '狗鱼科',
    familyLatin: 'Esocidae',
    aliases: ['阿穆尔狗鱼', '黑斑梭鱼', '狗鱼'],
    image: '/atlas/esox-reichertii.webp',
    layer: '草边浅滩 / 结构伏击',
    habitat: '黑龙江流域等寒温带河流、湖泊草滩与倒木伏击区',
    lures: '大米诺、复合亮片、大波爬、大型软鱼（需配防咬前导）',
    typicalSize: '40 – 100 cm',
    description: '吻部扁长似鸭嘴、满口利齿，银灰体侧遍布黑斑，瞬间突袭速度极快。'
  },
  {
    id: 'perca-fluviatilis',
    name: '河鲈',
    latin: 'Perca fluviatilis',
    family: '鲈科',
    familyLatin: 'Percidae',
    aliases: ['五道黑', '欧洲河鲈', '赤鲈'],
    image: '/atlas/perca-fluviatilis.webp',
    layer: '中下层 / 草边石岸',
    habitat: '新疆及寒温带湖泊河流的草边、石岸与码头结构区',
    lures: '旋转亮片、小T尾铅头钩、微物VIB、小摇滚',
    typicalSize: '18 – 38 cm',
    description: '体侧具 5–7 条醒目暗色横带，腹鳍与尾鳍呈橘红色，集群掠食极具攻击性。'
  },
  {
    id: 'lepomis-macrochirus',
    name: '蓝鳃太阳鱼',
    latin: 'Lepomis macrochirus',
    family: '太阳鱼科',
    familyLatin: 'Centrarchidae',
    aliases: ['太阳鱼', '蓝鳃'],
    image: '/atlas/lepomis-macrochirus.webp',
    layer: '近岸浅水 / 草边',
    habitat: '池塘、湖库近岸水草、栈道与缓流浅湾',
    lures: '1–2.5g 微物亮片、微型软虫、毛钩',
    typicalSize: '12 – 22 cm',
    description: '鳃盖后缘具标志性深蓝黑耳斑，体色斑斓，UL 微物作钓趣味极高。'
  },
  {
    id: 'channa-maculata',
    name: '斑鳢',
    latin: 'Channa maculata',
    family: '鳢科',
    familyLatin: 'Channidae',
    aliases: ['斑点黑鱼', '花斑鳢', '生鱼'],
    image: '/atlas/channa-maculata.webp',
    layer: '浅水草区 / 沟渠',
    habitat: '华南水草茂密、淤泥底质的河流、池塘与静水沟渠',
    lures: '雷蛙、无铅软虫、复合亮片',
    typicalSize: '25 – 60 cm',
    description: '头顶具两道清晰黑色纵纹，体侧两排整齐黑斑，南方水域常见雷强对象鱼。'
  },
  {
    id: 'ictalurus-punctatus',
    name: '斑点叉尾鮰',
    latin: 'Ictalurus punctatus',
    family: '鮰科',
    familyLatin: 'Ictaluridae',
    aliases: ['叉尾鮰', '沟鲶', '美国鮰', '清江鱼'],
    image: '/atlas/ictalurus-punctatus.webp',
    layer: '底层 / 缓流深潭',
    habitat: '湖库、池塘与河流的底层缓流与深坑区',
    lures: '深潜摇滚、软虫底跳、重型VIB',
    typicalSize: '30 – 65 cm',
    description: '尾鳍深叉、体侧散布细小黑点，力量浑厚耐力极强，暮色后活性显著上升。'
  },
  {
    id: 'micropterus-dolomieu',
    name: '小口黑鲈',
    latin: 'Micropterus dolomieu',
    family: '太阳鱼科',
    familyLatin: 'Centrarchidae',
    aliases: ['小口鲈', '小嘴鲈'],
    image: '/atlas/micropterus-dolomieu.webp',
    layer: '清水乱石 / 流水结构',
    habitat: '水质清澈、含氧量高的深水乱石滩、砾石岸与缓流管理钓场',
    lures: '倒钓软虫、小摇滚、复合亮片、悬浮米诺',
    typicalSize: '25 – 48 cm',
    description: '上颌后端不超过眼中线，体呈青铜色具虎纹竖带，爆发力与洗鳃频率堪比同体型大口黑鲈。'
  },
  {
    id: 'sander-lucioperca',
    name: '梭鲈',
    latin: 'Sander lucioperca',
    family: '鲈科',
    familyLatin: 'Percidae',
    aliases: ['梭鲈鱼', '欧亚梭鲈', '白梭吻鲈'],
    image: '/atlas/sander-lucioperca.webp',
    layer: '深水底层 / 硬底斜坡',
    habitat: '西北及寒温带大型湖库与较深河道的硬底斜坡与深浅交界',
    lures: '铅头钩T尾、重型VIB、深潜米诺、铁板',
    typicalSize: '35 – 75 cm',
    description: '体型修长似梭、具犬齿与反光夜视眼，晨昏贴底慢跳极易激发凶猛截口。'
  },
  {
    id: 'acrossocheilus-fasciatus',
    name: '条纹光唇鱼',
    latin: 'Acrossocheilus fasciatus',
    family: '鲤科',
    familyLatin: 'Cyprinidae',
    aliases: ['光唇鱼', '溪石斑', '石斑鱼'],
    image: '/atlas/acrossocheilus-fasciatus.webp',
    layer: '山溪急流底层',
    habitat: '我国东部及华南清澈高溶氧山地溪流砾石底急滩',
    lures: '1–3g 旋转亮片、微物沉水米诺、微型软虫',
    typicalSize: '12 – 22 cm',
    description: '体侧具 6 条清晰黑色竖带，喜贴石底逆流游弋，是溪流微物最具观赏性的原生鱼之一。'
  },
  {
    id: 'silurus-meridionalis',
    name: '大口鲇',
    latin: 'Silurus meridionalis',
    family: '鲇科',
    familyLatin: 'Siluridae',
    aliases: ['南方大口鲇', '大口鲶', '河鲶'],
    image: '/atlas/silurus-meridionalis.webp',
    layer: '江河深潭底层',
    habitat: '长江水系及南方大江河深潭、乱石坝脚与底层结构区',
    lures: '大型铅头钩软鱼、重型VIB、深潜大摇滚',
    typicalSize: '45 – 110 cm',
    description: '口裂极宽远超眼后缘，体型远大于普通土鲇，为长江流域典型大型底栖掠食鱼。'
  }
]

export const speciesFamilies = [...new Set(presetSpecies.map(s => s.family))]

export function matchPresetSpecies(catchName?: string | null): PresetSpecies | undefined {
  const q = (catchName ?? '').trim().toLowerCase()
  if (!q) return undefined
  return presetSpecies.find(s =>
    s.name.toLowerCase() === q
    || s.latin.toLowerCase() === q
    || s.aliases.some(a => a.toLowerCase() === q)
    || s.name.toLowerCase().includes(q)
    || s.aliases.some(a => q.includes(a.toLowerCase()))
  )
}

export function matchingSpeciesTerms(rawQuery: string): string[] {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return []
  const terms = new Set<string>()
  for (const s of presetSpecies) {
    const matched = s.name.toLowerCase().includes(q)
      || s.latin.toLowerCase().includes(q)
      || s.aliases.some(a => a.toLowerCase().includes(q) || (q.length >= 2 && q.includes(a.toLowerCase())))
    if (matched) {
      terms.add(s.name)
      for (const a of s.aliases) terms.add(a)
    }
  }
  return [...terms]
}

export function rankedSpecies(query: string): PresetSpecies[] {
  const q = query.trim().toLowerCase()
  if (!q) return [...presetSpecies]
  const matches: PresetSpecies[][] = [[], [], []]
  for (const fish of presetSpecies) {
    let rank = 3
    for (const raw of [fish.name, fish.latin, fish.family, fish.familyLatin, ...fish.aliases]) {
      const term = raw.toLowerCase()
      if (term === q) { rank = 0; break }
      if (term.startsWith(q)) rank = 1
      else if (term.includes(q)) rank = Math.min(rank, 2)
    }
    matches[rank]?.push(fish)
  }
  return matches.flat()
}

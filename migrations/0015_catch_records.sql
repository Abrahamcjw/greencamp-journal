-- Independent catches share the existing catch, media, owner and equipment records.
ALTER TABLE catches ADD COLUMN preset_species_id TEXT;
ALTER TABLE catches ADD COLUMN owner_id TEXT REFERENCES equipment_owners(id) ON DELETE SET NULL;
ALTER TABLE catches ADD COLUMN ended_at TEXT;
ALTER TABLE catches ADD COLUMN cover_media_id TEXT REFERENCES media(id) ON DELETE SET NULL;
ALTER TABLE techniques ADD COLUMN removed_at TEXT;
ALTER TABLE equipment_owners ADD COLUMN last_catch_owner INTEGER NOT NULL DEFAULT 0 CHECK(last_catch_owner IN (0,1));
CREATE UNIQUE INDEX idx_one_last_catch_owner ON equipment_owners(last_catch_owner) WHERE last_catch_owner=1;

UPDATE catches SET ended_at=occurred_at,
  cover_media_id=(SELECT media_id FROM media_links WHERE catch_id=catches.id ORDER BY position,id LIMIT 1);

-- Frozen list from shared/species.ts. Historical labels must be exact and unambiguous.
-- Keep the legacy species_id and name, even when a preset can be identified.
WITH presets(id, labels) AS (
  VALUES
    ('culter-alburnus', '["翘嘴鲌","翘嘴","白鱼","大白鱼","翘嘴巴","翘壳","Culter alburnus"]'),
    ('micropterus-salmoides', '["大口黑鲈","鲈鱼","加州鲈","大口鲈","黑鲈","Micropterus salmoides"]'),
    ('siniperca-chuatsi', '["鳜鱼","鳜","桂鱼","鳌花","季花鱼","桂花鱼","Siniperca chuatsi"]'),
    ('channa-argus', '["乌鳢","黑鱼","财鱼","生鱼","蛇头鱼","乌鱼","Channa argus"]'),
    ('hemiculter-leucisculus', '["餐条","䱗","白条","䱗条","白鲦","青鳞子","Hemiculter leucisculus"]'),
    ('opsariichthys-bidens', '["马口鱼","马口","山鳡","桃花鱼","宽口","Opsariichthys bidens"]'),
    ('chanodichthys-mongolicus', '["蒙古鲌","红尾","红梢","蒙古红鲌","黄尾","Chanodichthys mongolicus"]'),
    ('chanodichthys-dabryi', '["青梢红鲌","青稍","青梢","达氏鲌","Chanodichthys dabryi"]'),
    ('elopichthys-bambusa', '["鱤鱼","鳡","水老虎","竿鱼","黄钻","黄颊鱼","Elopichthys bambusa"]'),
    ('spinibarbus-hollandi', '["光倒刺鲃","军鱼","光鱼","倒刺鲃","何氏棘鲃","Spinibarbus hollandi"]'),
    ('zacco-platypus', '["宽鳍鱲","溪哥","宽鳍","桃花鱼","青猫","Zacco platypus"]'),
    ('oreochromis-niloticus', '["尼罗罗非鱼","罗非","罗非鱼","非洲鲫鱼","福寿鱼","吴郭鱼","Oreochromis niloticus"]'),
    ('oncorhynchus-mykiss', '["虹鳟","硬头鳟","虹鲑","虹鳟鱼","三文鳟","Oncorhynchus mykiss"]'),
    ('silurus-asotus', '["鲇鱼","鲇","土鲇","溪鲇","花鲇","鲶鱼","Silurus asotus"]'),
    ('tachysurus-fulvidraco', '["黄颡鱼","黄辣丁","嘎牙子","昂刺鱼","黄骨鱼","黄姑","Tachysurus fulvidraco"]'),
    ('cyprinus-carpio', '["鲤鱼","鲤","红鲤","镜鲤","拐子","Cyprinus carpio"]'),
    ('carassius-auratus', '["鲫鱼","鲫","土鲫","鲋鱼","鲫瓜子","Carassius auratus"]'),
    ('ctenopharyngodon-idella', '["草鱼","鲩鱼","草鲩","油鲩","鯶子","Ctenopharyngodon idella"]'),
    ('mylopharyngodon-piceus', '["青鱼","螺蛳青","乌青","青鲩","黑鲩","Mylopharyngodon piceus"]'),
    ('hypophthalmichthys-molitrix', '["鲢鱼","鲢","白鲢","跳鲢","鲢子","Hypophthalmichthys molitrix"]'),
    ('hypophthalmichthys-nobilis', '["鳙鱼","鳙","花鲢","胖头鱼","大头鱼","黑鲢","Hypophthalmichthys nobilis"]'),
    ('parabramis-pekinensis', '["长春鳊","鳊","鳊鱼","鳊花","武昌鱼","长身鳊","Parabramis pekinensis"]'),
    ('squaliobarbus-curriculus', '["赤眼鳟","红眼","红眼鱼","醉角眼","野草鱼","Squaliobarbus curriculus"]'),
    ('cirrhinus-molitorella', '["鲮鱼","鲮","土鲮","雪鲮","鲮公","Cirrhinus molitorella"]'),
    ('lateolabrax-maculatus', '["花鲈","七星鲈","海鲈","寨花","中国花鲈","Lateolabrax maculatus"]'),
    ('siniperca-scherzeri', '["斑鳜","花鳜","豹纹鳜","石桂鱼","Siniperca scherzeri"]'),
    ('siniperca-knerii', '["大眼鳜","大眼桂鱼","大眼鳜鱼","Siniperca knerii"]'),
    ('esox-reichertii', '["黑斑狗鱼","阿穆尔狗鱼","黑斑梭鱼","狗鱼","Esox reichertii"]'),
    ('perca-fluviatilis', '["河鲈","五道黑","欧洲河鲈","赤鲈","Perca fluviatilis"]'),
    ('lepomis-macrochirus', '["蓝鳃太阳鱼","太阳鱼","蓝鳃","Lepomis macrochirus"]'),
    ('channa-maculata', '["斑鳢","斑点黑鱼","花斑鳢","生鱼","Channa maculata"]'),
    ('ictalurus-punctatus', '["斑点叉尾鮰","叉尾鮰","沟鲶","美国鮰","清江鱼","Ictalurus punctatus"]'),
    ('micropterus-dolomieu', '["小口黑鲈","小口鲈","小嘴鲈","Micropterus dolomieu"]'),
    ('sander-lucioperca', '["梭鲈","梭鲈鱼","欧亚梭鲈","白梭吻鲈","Sander lucioperca"]'),
    ('acrossocheilus-fasciatus', '["条纹光唇鱼","光唇鱼","溪石斑","石斑鱼","Acrossocheilus fasciatus"]'),
    ('silurus-meridionalis', '["大口鲇","南方大口鲇","大口鲶","河鲶","Silurus meridionalis"]')
), exact_match(label, id) AS (
  SELECT lower(j.value), min(p.id)
  FROM presets p, json_each(p.labels) j
  GROUP BY lower(j.value) HAVING count(DISTINCT p.id)=1
)
UPDATE catches SET preset_species_id=(SELECT id FROM exact_match WHERE label=lower(trim(catches.name)));

CREATE TABLE catch_equipment (
  catch_id TEXT NOT NULL REFERENCES catches(id) ON DELETE CASCADE,
  equipment_id TEXT NOT NULL REFERENCES equipment(id),
  position INTEGER NOT NULL CHECK(position>=0),
  PRIMARY KEY(catch_id,equipment_id),
  UNIQUE(catch_id,position)
) STRICT;
CREATE TABLE catch_rigs (
  catch_id TEXT NOT NULL REFERENCES catches(id) ON DELETE CASCADE,
  technique_id TEXT NOT NULL REFERENCES techniques(id),
  position INTEGER NOT NULL CHECK(position>=0),
  PRIMARY KEY(catch_id,technique_id),
  UNIQUE(catch_id,position)
) STRICT;
INSERT INTO catch_rigs(catch_id,technique_id,position)
  SELECT id,technique_id,0 FROM catches WHERE technique_id IS NOT NULL;
CREATE INDEX idx_catches_owner ON catches(owner_id);
CREATE INDEX idx_catches_preset ON catches(preset_species_id);
CREATE INDEX idx_catches_cover ON catches(cover_media_id);
CREATE INDEX idx_catch_equipment_item ON catch_equipment(equipment_id,catch_id);
CREATE INDEX idx_catch_rigs_rig ON catch_rigs(technique_id,catch_id);

-- Use the current rig composition, including retained historical rigs. UNION deduplicates use.
CREATE VIEW catch_equipment_usage AS
  SELECT catch_id,equipment_id FROM catch_equipment
  UNION SELECT c.id,i.equipment_id FROM catches c JOIN loadout_version_items i ON i.version_id=c.loadout_version_id
  UNION SELECT r.catch_id,t.rod_equipment_id FROM catch_rigs r JOIN techniques t ON t.id=r.technique_id WHERE t.rod_equipment_id IS NOT NULL
  UNION SELECT r.catch_id,t.reel_equipment_id FROM catch_rigs r JOIN techniques t ON t.id=r.technique_id WHERE t.reel_equipment_id IS NOT NULL
  UNION SELECT r.catch_id,t.lure_equipment_id FROM catch_rigs r JOIN techniques t ON t.id=r.technique_id WHERE t.lure_equipment_id IS NOT NULL;

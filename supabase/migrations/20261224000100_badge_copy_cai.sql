-- COPY-01: align the legacy badge labels/criteria with the 9-chapter CAI
-- flow. Applied migrations are immutable (ADR-0003), so this is a new
-- idempotent UPDATE by natural key: badge keys, award_event values and
-- the XP/award semantics stay untouched. Only label_th and award_rule_th
-- are rewritten; legacy badges that the CAI flow no longer awards are
-- explicitly marked as accumulated badges from the previous curriculum.

update public.ppg_badge_types set award_rule_th = 'แบดจ์สะสมจากหลักสูตรเดิม — ผ่านแบบฝึกหัดแรก (+50 XP ครั้งเดียว)' where badge_key = 'first_steps';
update public.ppg_badge_types set award_rule_th = 'แบดจ์สะสมจากหลักสูตรเดิม — พร้อมทำภารกิจความรู้ครั้งแรก (+100 XP ครั้งเดียว)' where badge_key = 'mission_ready';
update public.ppg_badge_types set label_th = 'ภารกิจความรู้บทที่ 1', award_rule_th = 'ผ่านภารกิจความรู้บทที่ 1 ที่ 70% (+100 XP ครั้งเดียว) — แบดจ์สะสมจากหลักสูตรเดิม' where badge_key = 'module_01_mission';
update public.ppg_badge_types set label_th = 'ภารกิจความรู้บทที่ 2', award_rule_th = 'ผ่านภารกิจความรู้บทที่ 2 ที่ 70% (+100 XP ครั้งเดียว) — แบดจ์สะสมจากหลักสูตรเดิม' where badge_key = 'module_02_mission';
update public.ppg_badge_types set label_th = 'ภารกิจความรู้บทที่ 3', award_rule_th = 'ผ่านภารกิจความรู้บทที่ 3 ที่ 70% (+100 XP ครั้งเดียว) — แบดจ์สะสมจากหลักสูตรเดิม' where badge_key = 'module_03_mission';
update public.ppg_badge_types set label_th = 'ภารกิจความรู้บทที่ 4', award_rule_th = 'ผ่านภารกิจความรู้บทที่ 4 ที่ 70% (+100 XP ครั้งเดียว) — แบดจ์สะสมจากหลักสูตรเดิม' where badge_key = 'module_04_mission';
update public.ppg_badge_types set label_th = 'ภารกิจความรู้บทที่ 5', award_rule_th = 'ผ่านภารกิจความรู้บทที่ 5 ที่ 70% (+100 XP ครั้งเดียว) — แบดจ์สะสมจากหลักสูตรเดิม' where badge_key = 'module_05_mission';
update public.ppg_badge_types set label_th = 'ภารกิจความรู้บทที่ 6', award_rule_th = 'ผ่านภารกิจความรู้บทที่ 6 ที่ 70% (+100 XP ครั้งเดียว) — แบดจ์สะสมจากหลักสูตรเดิม' where badge_key = 'module_06_mission';
update public.ppg_badge_types set label_th = 'ภารกิจความรู้บทที่ 7', award_rule_th = 'ผ่านภารกิจความรู้บทที่ 7 ที่ 70% (+100 XP ครั้งเดียว) — แบดจ์สะสมจากหลักสูตรเดิม' where badge_key = 'module_07_mission';
update public.ppg_badge_types set label_th = 'ภารกิจความรู้บทที่ 8', award_rule_th = 'ผ่านภารกิจความรู้บทที่ 8 ครั้งแรก (แบดจ์สะสมจากหลักสูตรเดิม)' where badge_key = 'module_08_mission';
update public.ppg_badge_types set label_th = 'ภารกิจความรู้บทที่ 9', award_rule_th = 'ผ่านภารกิจความรู้บทที่ 9 ครั้งแรก (แบดจ์สะสมจากหลักสูตรเดิม)' where badge_key = 'module_09_mission';
update public.ppg_badge_types set label_th = 'ภารกิจความรู้ทบทวน', award_rule_th = 'ผ่านภารกิจความรู้ทบทวนครั้งแรก (แบดจ์สะสมจากหลักสูตรเดิม)' where badge_key = 'module_10_mission';
update public.ppg_badge_types set award_rule_th = 'แบดจ์สะสมจากหลักสูตรเดิม — ผ่านด่านสุดท้ายของหลักสูตร (+300 XP ครั้งเดียว) หลักสูตร CAI ใช้แบดจ์ผ่านครบทั้งเก้าบท' where badge_key = 'final_boss';
update public.ppg_badge_types set award_rule_th = 'แบดจ์สะสมจากหลักสูตรเดิม — ยอด XP รวมจริงถึง 400 XP (เลเวล 5) ในรุ่นก่อนหน้า' where badge_key = 'level_5';
update public.ppg_badge_types set award_rule_th = 'แบดจ์สะสมจากหลักสูตรเดิม — เรียนจบหลักสูตรรุ่นก่อนหน้า หลักสูตร CAI ใช้แบดจ์ผ่านครบทั้งเก้าบทและทำข้อสอบปลายภาค' where badge_key = 'course_complete';

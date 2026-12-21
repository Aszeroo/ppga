-- ============================================================================
-- Learning Arcade MVP content seed (GAME-04 backend).
--
-- Provisional D9 scope: three draft practice games reusing three templates.
--   * chapter-04-text-doctor     (chapter 4, slide_doctor)  - 6 items
--   * chapter-06-chart-match     (chapter 6, quick_match)   - 6 items
--   * chapter-08-timing-director (chapter 8, order_up)      - 6 items
--
-- D7 publication gate: migrations seed every game as publication_state = 'draft'
-- so applying migrations never exposes unreviewed content. The ON CONFLICT
-- refresh below deliberately omits publication_state, so a content re-seed
-- never silently reverts an owner-approved published game back to draft;
-- inserts still default to draft. Local development and tests publish the
-- three keys in supabase/seed.sql (local-only). Production publication
-- requires a separate owner-approved migration/admin step after D7/D8/D9
-- sign-off (see docs/plans/2026-12-21-learning-arcade-mvp.md).
--
-- Thai copy is drawn from the shipped chapter 4/6/8 lesson content, mission
-- banks, and mini-checks; mock slide lines and ordering prompts are authored
-- against those lessons without adding new factual claims. D7 content/owner
-- review is still pending (see docs/plans/2026-12-21-learning-arcade-mvp.md).
-- Answer keys live only in ppg_game_items.check_answer_key; the start RPC
-- never projects them. Rewards are provisional D8 defaults (+10 XP first
-- clear, 50 XP Asia/Bangkok daily cap, no XP on replay).
-- ============================================================================

begin;

insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-04-text-doctor', 'chapter-04', 'slide_doctor', 'คุณหมอข้อความ', 'ตรวจสไลด์ตัวอย่างแล้วเลือกวิธีแก้ข้อความให้ถูกต้อง ทบทวนบทที่ 4', 'draft', 1, '{"concept":"text_doctor","source":"chapter-04"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();
insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-06-chart-match', 'chapter-06', 'quick_match', 'จับคู่แผนภูมิ', 'จับคู่ชนิดแผนภูมิ แท็บ และองค์ประกอบให้เหมาะกับงานนำเสนอ ทบทวนบทที่ 6', 'draft', 2, '{"concept":"chart_match","source":"chapter-06"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();
insert into public.ppg_games (game_key, chapter_key, template, title_th, description_th, publication_state, order_index, config) values ('chapter-08-timing-director', 'chapter-08', 'order_up', 'ผู้กำกับการเคลื่อนไหว', 'เรียงลำดับการเปลี่ยนสไลด์ แอนิเมชัน และเส้นทางการเคลื่อนไหวให้ถูกต้อง ทบทวนบทที่ 8', 'draft', 3, '{"concept":"timing_director","source":"chapter-08"}'::jsonb)
on conflict (game_key) do update set chapter_key = excluded.chapter_key, template = excluded.template, title_th = excluded.title_th, description_th = excluded.description_th, order_index = excluded.order_index, config = excluded.config, updated_at = now();

delete from public.ppg_game_items where game_key = 'chapter-04-text-doctor';
insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-04-text-doctor', 1, 'ถ้าข้อความยาวเกินกล่องจนล้นออกมาควรทำอย่างไร', '{"slide":{"title_th":"ข้อความล้นกล่อง","lines":["ข้อความยาวมากในกล่องเดียว","ข้อความล้นออกนอกกล่องจนอ่านไม่ครบ"]},"options":[{"key":"a","text_th":"เพิ่มขนาดตัวอักษร"},{"key":"b","text_th":"ลดขนาดตัวอักษรหรือแบ่งเป็นสองกล่อง"},{"key":"c","text_th":"ปล่อยให้ล้นออกนอกสไลด์"}]}'::jsonb, 'b', 'ข้อความที่ล้นออกนอกกล่องจะอ่านไม่ครบ ควรลดขนาดหรือแบ่งเนื้อหาให้พอดีกับกล่อง'),
  ('chapter-04-text-doctor', 2, 'รายการที่เป็นขั้นตอนตามลำดับควรใช้แบบใด', '{"slide":{"title_th":"ขั้นตอนการแทรกสไลด์","lines":["• คลิกที่มุมมอง Slide Sorter (ตัวเรียงลำดับสไลด์)","• คลิกเมาส์วางเคอร์เซอร์ด้านหน้าแผ่นสไลด์ที่ต้องการแทรก","• คลิกขวาตรงตำแหน่งเคอร์เซอร์ แล้วเลือก New Slide (สไลด์ใหม่)"]},"options":[{"key":"a","text_th":"สัญลักษณ์แสดงหัวข้อ"},{"key":"b","text_th":"การจัดลำดับเลข"},{"key":"c","text_th":"ไม่ต้องมีรายการ"}]}'::jsonb, 'b', 'การจัดลำดับเลขบอกลำดับของขั้นตอน ขณะที่สัญลักษณ์แสดงหัวข้อไม่บอก'),
  ('chapter-04-text-doctor', 3, 'ควรเน้นข้อความอย่างไร', '{"slide":{"title_th":"เน้นข้อความทั้งสไลด์","lines":["ทุกคำในสไลด์ถูกเน้นด้วยตัวหนา สี และเงา","ผู้ฟังจึงไม่รู้ว่าจุดใดสำคัญที่สุด"]},"options":[{"key":"a","text_th":"เน้นทุกคำในสไลด์"},{"key":"b","text_th":"เน้นหนึ่งหรือสองจุดสำคัญต่อสไลด์"},{"key":"c","text_th":"ใช้ตัวหนาทั้งย่อหน้า"}]}'::jsonb, 'b', 'การเน้นช่วยให้ผู้ฟังเห็นจุดสำคัญได้ง่ายขึ้น ควรเน้นเพียงหนึ่งหรือสองจุดต่อสไลด์ เน้นมากเกินไปทำให้ไม่มีอะไรเด่น'),
  ('chapter-04-text-doctor', 4, 'การตกแต่งสไลด์ที่ดีควรทำอะไร', '{"slide":{"title_th":"สไลด์สีเยอะและภาพเยอะ","lines":["พื้นหลังใช้หลายสีและใส่ภาพทุกภาพที่มี","ข้อความสำคัญอ่านยากขึ้น"]},"options":[{"key":"a","text_th":"ใช้สีและพื้นหลังที่อ่านง่ายและสอดคล้องกับเนื้อหา"},{"key":"b","text_th":"ใส่สีหลายแบบทุกสไลด์"},{"key":"c","text_th":"ใช้ภาพทุกภาพที่มี"}]}'::jsonb, 'a', 'การตกแต่งที่ดีช่วยให้อ่านง่าย ไม่ใช่ใส่ทุกอย่างลงไป'),
  ('chapter-04-text-doctor', 5, 'กล่องข้อความใช้เมื่อใด', '{"slide":{"title_th":"ข้อความอยู่นอกเค้าโครง","lines":["ต้องการวางข้อความไว้มุมล่างขวาของสไลด์","เค้าโครงไม่มีกรอบสำหรับตำแหน่งนี้"]},"options":[{"key":"a","text_th":"เมื่อต้องวางข้อความในตำแหน่งที่เค้าโครงไม่มี"},{"key":"b","text_th":"เมื่อต้องเปลี่ยนธีมทั้งชุด"},{"key":"c","text_th":"เมื่อต้องซ่อนสไลด์"}]}'::jsonb, 'a', 'กล่องข้อความให้คุณวางข้อความในตำแหน่งอิสระโดยไม่ต้องมีเพลซโฮลเดอร์'),
  ('chapter-04-text-doctor', 6, 'ซ่อนสไลด์เหมาะสมกับสถานการณ์ข้อใด', '{"slide":{"title_th":"สไลด์สำรองที่ยังไม่ใช้","lines":["มีสไลด์ตัวอย่างที่ต้องเก็บไว้ใช้ภายหลัง","แต่ไม่ต้องการแสดงในการนำเสนอครั้งนี้"]},"options":[{"key":"a","text_th":"สไลด์ที่ไม่ต้องแสดงแต่ต้องเก็บ"},{"key":"b","text_th":"สไลด์ที่ต้องการลบทิ้ง"},{"key":"c","text_th":"สไลด์ที่ต้องแสดงทุกครั้ง"}]}'::jsonb, 'a', 'การซ่อนสไลด์เก็บเนื้อหาไว้ใช้ภายหลังโดยไม่แสดงเมื่อนำเสนอ');

delete from public.ppg_game_items where game_key = 'chapter-06-chart-match';
insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-06-chart-match', 1, 'แผนภูมิมีประโยชน์อย่างไร', '{"options":[{"key":"a","text_th":"แสดงตัวเลขและแนวโน้มเพื่อให้ผู้ฟังเห็นรูปแบบเร็ว"},{"key":"b","text_th":"ใส่ข้อความยาว ๆ"},{"key":"c","text_th":"ระบุแหล่งที่มาของข้อมูล"}]}'::jsonb, 'a', 'แผนภูมิเปลี่ยนตัวเลขกลายเป็นภาพที่ผู้ฟังเห็นรูปแบบและแนวโน้มเร็ว'),
  ('chapter-06-chart-match', 2, 'แผนภูมิใดเหมาะสมสำหรับเปรียบเทียบค่าระหว่างหมวด', '{"options":[{"key":"a","text_th":"แผนภูมิคอลัมน์"},{"key":"b","text_th":"แผนภูมิวงกลม"},{"key":"c","text_th":"แผนภูมิเส้น"}]}'::jsonb, 'a', 'แผนภูมิคอลัมน์เปรียบเทียบค่าระหว่างหมวดชัดเจน แผนภูมิวงกลมแสดงส่วนของทั้งหมด แผนภูมิเส้นแสดงแนวโน้ม'),
  ('chapter-06-chart-match', 3, 'เมื่อจะสร้างแผนภูมิ ควรเริ่มจากที่ไหน', '{"options":[{"key":"a","text_th":"แท็บ Insert จากนั้น Chart"},{"key":"b","text_th":"แท็บ Home จากนั้นตัวหนา"},{"key":"c","text_th":"แท็บ Design จากนั้น Themes"}]}'::jsonb, 'a', 'สร้างแผนภูมิเริ่มจากแท็บ Insert เลือก Chart จากนั้นเลือกชนิด'),
  ('chapter-06-chart-match', 4, 'พิมพ์ตัวเลขสำหรับแผนภูมิที่ไหน', '{"options":[{"key":"a","text_th":"ในบันทึกผู้บรรยาย"},{"key":"b","text_th":"ในแผ่นข้อมูล"},{"key":"c","text_th":"ใน Slide Master"}]}'::jsonb, 'b', 'แผนภูมิเปิดแผ่นข้อมูลสำหรับพิมพ์ตัวเลข เมื่อเปลี่ยนตัวเลขแผนภูมิอัปเดตทันที'),
  ('chapter-06-chart-match', 5, 'แท็บใดแสดงเมื่อเลือกแผนภูมิ', '{"options":[{"key":"a","text_th":"แท็บ Chart Design"},{"key":"b","text_th":"แท็บ Review"},{"key":"c","text_th":"แท็บ Transitions"}]}'::jsonb, 'a', 'เลือกแผนภูมิจากนั้นแท็บ Chart Design จะแสดงขึ้นเพื่อเปลี่ยนประเภทแผนภูมิและเพิ่มองค์ประกอบ'),
  ('chapter-06-chart-match', 6, 'แท็บใดมี Shape Fill, Shape Outline และ Shape Effects สำหรับแผนภูมิ', '{"options":[{"key":"a","text_th":"แท็บ Insert"},{"key":"b","text_th":"แท็บ Home"},{"key":"c","text_th":"แท็บ Format"}]}'::jsonb, 'c', 'แท็บ Format มี Shape Fill, Shape Outline และเอฟเฟกต์สำหรับตกแต่งองค์ประกอบแผนภูมิที่เลือก');

delete from public.ppg_game_items where game_key = 'chapter-08-timing-director';
insert into public.ppg_game_items (game_key, order_index, prompt_th, payload, check_answer_key, explanation_th) values
  ('chapter-08-timing-director', 1, 'เรียงลำดับขั้นตอนการใส่เอฟเฟกต์เปลี่ยนแผ่นสไลด์ให้ถูกต้อง', '{"cards":[{"key":"c","text_th":"คลิกแท็บ Transitions (การเปลี่ยน)"},{"key":"a","text_th":"คลิกมุมมอง Slide Sorter View (ตัวเรียงลำดับสไลด์)"},{"key":"d","text_th":"คลิกเลือกรูปแบบที่ต้องการเปลี่ยนสไลด์"},{"key":"e","text_th":"คลิกปุ่ม Slide Show เพื่อแสดงผลลัพธ์จากการเปลี่ยนแผ่นสไลด์"},{"key":"b","text_th":"คลิกสไลด์แผ่นที่ 1"}]}'::jsonb, 'a,b,c,d,e', 'เริ่มจากเปิดมุมมอง Slide Sorter เลือกสไลด์ แล้วจึงไปที่แท็บ Transitions เพื่อเลือกรูปแบบและทดสอบด้วย Slide Show'),
  ('chapter-08-timing-director', 2, 'เรียงลำดับขั้นตอนการเลือกเสียงขณะเปลี่ยนแผ่นสไลด์ให้ถูกต้อง', '{"cards":[{"key":"d","text_th":"คลิก Loop Until Next Sound (วนรอบจนถึงเสียงถัดไป)"},{"key":"b","text_th":"คลิกปุ่มลูกศรข้างเสียงเปลี่ยนสไลด์"},{"key":"f","text_th":"เลือกเอฟเฟกต์ที่ต้องการ"},{"key":"a","text_th":"คลิกเลือกแผ่นสไลด์"},{"key":"e","text_th":"คลิกเลือก Effect Options (ตัวเลือกเอฟเฟกต์)"},{"key":"c","text_th":"กำหนดเสียงประกอบในขณะที่เปลี่ยนสไลด์ (Transition Sound)"}]}'::jsonb, 'a,b,c,d,e,f', 'ตั้งเสียงเปลี่ยนสไลด์จากสไลด์ที่เลือก แล้วจึงวนรอบเสียงและเลือก Effect Options'),
  ('chapter-08-timing-director', 3, 'เรียงลำดับขั้นตอนการเพิ่มแอนิเมชันให้กับวัตถุให้ถูกต้อง', '{"cards":[{"key":"c","text_th":"คลิกปุ่ม Animation Pane (บานหน้าต่างภาพเคลื่อนไหว)"},{"key":"f","text_th":"เลือกเอฟเฟกต์ภาพเคลื่อนไหวที่ต้องการ"},{"key":"a","text_th":"เปิดไฟล์ข้อมูล เช่น ใบงาน หรือสไลด์ที่ต้องการ"},{"key":"e","text_th":"คลิกปุ่ม More (เพิ่มเติม)"},{"key":"d","text_th":"คลิกปุ่ม Add Animation (เพิ่มภาพเคลื่อนไหว)"},{"key":"b","text_th":"คลิกแท็บ Animations (ภาพเคลื่อนไหว)"}]}'::jsonb, 'a,b,c,d,e,f', 'เปิดไฟล์ก่อน แล้วคลิกแท็บ Animations เปิด Animation Pane และเลือกเอฟเฟกต์ภาพเคลื่อนไหว'),
  ('chapter-08-timing-director', 4, 'เรียงลำดับขั้นตอนการกำหนดเวลาแอนิเมชันให้ถูกต้อง', '{"cards":[{"key":"b","text_th":"คลิกปุ่มลูกศรลำดับ 1 เพื่อเปิดเมนูรายการ"},{"key":"e","text_th":"คลิกปุ่ม OK (ตกลง)"},{"key":"c","text_th":"คลิกรายการ Timing… (การกำหนดเวลา)"},{"key":"a","text_th":"คลิกที่ข้อความให้มีจุดแฮนเดิล (Handle) เพื่อกำหนดภาพเคลื่อนไหว"},{"key":"d","text_th":"คลิกลูกศร Delay และ Duration เพื่อกำหนดเวลา"}]}'::jsonb, 'a,b,c,d,e', 'กำหนด Delay และ Duration ในรายการ Timing… แล้วยืนยันด้วยปุ่ม OK'),
  ('chapter-08-timing-director', 5, 'เรียงลำดับขั้นตอนการกำหนดเส้นทางการเคลื่อนไหวให้ถูกต้อง', '{"cards":[{"key":"d","text_th":"คลิกปุ่ม Effect Options เลือกรูปแบบ Scribble (วาดแบบขีด ๆ)"},{"key":"a","text_th":"คลิกตัวอักษรศิลป์ให้มีจุดควบคุมรอบ ๆ"},{"key":"e","text_th":"คลิกตามเส้นทางการเคลื่อนไหวของตัวอักษรจากต้นทางไปยังปลายทาง"},{"key":"c","text_th":"คลิก Custom Path (วาดเส้นทางแบบกำหนดเอง)"},{"key":"b","text_th":"คลิกปุ่ม More (เพิ่มเติม)"}]}'::jsonb, 'a,b,c,d,e', 'คลิกตัวอักษรศิลป์เพื่อวาดเส้นทางด้วย Custom Path แล้วคลิกตามเส้นทางจากต้นทางไปปลายทาง'),
  ('chapter-08-timing-director', 6, 'เรียงลำดับขั้นตอนการตั้งค่าแอนิเมชันแผนภูมิให้ถูกต้อง', '{"cards":[{"key":"e","text_th":"คลิก Timing… (การกำหนดเวลา)"},{"key":"g","text_th":"By Series (ตามชุดข้อมูล)"},{"key":"b","text_th":"คลิกแท็บ Animations (ภาพเคลื่อนไหว)"},{"key":"d","text_th":"คลิกปุ่มลูกศรของแผนภูมิ"},{"key":"a","text_th":"เปิดไฟล์ Graph.pptx"},{"key":"f","text_th":"คลิกแท็บ Chart Animation (การเคลื่อนไหวของแผนภูมิ)"},{"key":"c","text_th":"คลิกเลือกภาพเคลื่อนไหว เช่น Split (แยก)"}]}'::jsonb, 'a,b,c,d,e,f,g', 'ตั้งค่า Chart Animation เป็น By Series เพื่อให้แต่ละชุดข้อมูลของแผนภูมิแสดงทีละรายการ');

commit;

/* The body regions: the single list shared by the body figure (all four layers), the database and the connector.
   supabase/migrations/20261202000100_body_regions.sql is generated from this file (node shared/build-regions.js);
   edit the list here, then regenerate and add a new migration for the change.

   Region id = "<layer>.<part>" plus ".l" / ".r" for a side (the body's own left and right).
   Layers: muscle, skeleton, organ. (V2.9.2: the outer/skin layer is archived in tools/anatomy/archive/outer_layer.js;
   the muscle layer is the body's surface, and the surface regions at the end of the muscle list hold skin-level notes.) One extra region, "any.whole_body", is for notes that belong to no
   single place (a fever, a cold); the figure shows it as a chip beside the body, not on it.
   view: where the region is drawn: f = front, b = back, fb = both.
   muscle parts use the same keys as the Hevy muscle map (MUSCLE_KEYS in planner-mcp), so load and strength
   join on them directly. */
(function (root) {
  // [part, sided, view, English, Arabic]
  var L = {
    muscle: [
      ["chest", 1, "f", "Chest", "الصدر"], ["shoulders", 1, "fb", "Shoulders", "الكتفان"], ["rear", 1, "b", "Rear shoulders", "الكتف الخلفي"],
      ["traps", 1, "b", "Traps", "شبه المنحرفة"], ["lats", 1, "b", "Lats", "الظهر العريضة"], ["lower_back", 1, "b", "Lower back", "أسفل الظهر"],
      ["biceps", 1, "f", "Biceps", "العضلة ذات الرأسين"], ["triceps", 1, "b", "Triceps", "العضلة ثلاثية الرؤوس"], ["forearms", 1, "fb", "Forearms", "الساعدان"],
      ["abs", 0, "f", "Abs", "البطن"], ["obliques", 1, "f", "Obliques", "الخواصر"], ["glutes", 1, "b", "Glutes", "الأرداف"],
      ["quads", 1, "f", "Quads", "الفخذ الأمامي"], ["hamstrings", 1, "b", "Hamstrings", "الفخذ الخلفي"], ["adductors", 1, "f", "Adductors", "العضلات المقربة"],
      ["calves", 1, "b", "Calves", "السمانة"], ["neck", 0, "fb", "Neck", "الرقبة"],
      // V2.9.2: surface regions, so skin-level notes ("upper inner right thigh", "right groin") sit on the muscle surface
      ["head", 0, "fb", "Head (scalp)", "فروة الرأس"], ["face", 0, "f", "Face", "الوجه"], ["upper_back", 0, "b", "Upper back", "أعلى الظهر"],
      ["upper_arm", 1, "fb", "Upper arm, outside", "العضد"], ["elbow", 1, "b", "Elbow, back", "المرفق"], ["hand", 1, "fb", "Hand", "اليد"],
      ["hip", 1, "fb", "Hip, outside", "جانب الورك"], ["groin", 1, "f", "Groin", "الأربية"],
      ["thigh_front", 1, "f", "Thigh, front", "مقدمة الفخذ"], ["thigh_inner", 1, "f", "Thigh, inner", "باطن الفخذ"],
      ["thigh_outer", 1, "fb", "Thigh, outer", "جانب الفخذ"], ["thigh_back", 1, "b", "Thigh, back", "خلف الفخذ"],
      ["knee", 1, "f", "Knee, front", "مقدمة الركبة"], ["shin", 1, "f", "Shin, front", "مقدمة الساق"], ["ankle", 1, "fb", "Ankle, front", "مقدمة الكاحل"],
      ["foot", 1, "fb", "Foot, top", "ظهر القدم"],
    ],
    skeleton: [
      ["skull", 0, "fb", "Skull", "الجمجمة"], ["jaw", 0, "f", "Jaw", "الفك"],
      // spine sections (highlight the whole section) and single vertebrae (highlight one bone)
      ["cervical", 0, "b", "Neck spine (C1–C7)", "العمود العنقي"], ["thoracic", 0, "b", "Upper and mid spine (T1–T12)", "العمود الصدري"],
      ["lumbar", 0, "b", "Lower spine (L1–L5)", "العمود القطني"],
      ["c1", 0, "b", "C1 vertebra", "الفقرة العنقية ١"], ["c2", 0, "b", "C2 vertebra", "الفقرة العنقية ٢"], ["c3", 0, "b", "C3 vertebra", "الفقرة العنقية ٣"],
      ["c4", 0, "b", "C4 vertebra", "الفقرة العنقية ٤"], ["c5", 0, "b", "C5 vertebra", "الفقرة العنقية ٥"], ["c6", 0, "b", "C6 vertebra", "الفقرة العنقية ٦"],
      ["c7", 0, "b", "C7 vertebra", "الفقرة العنقية ٧"],
      ["t1", 0, "b", "T1 vertebra", "الفقرة الصدرية ١"], ["t2", 0, "b", "T2 vertebra", "الفقرة الصدرية ٢"], ["t3", 0, "b", "T3 vertebra", "الفقرة الصدرية ٣"],
      ["t4", 0, "b", "T4 vertebra", "الفقرة الصدرية ٤"], ["t5", 0, "b", "T5 vertebra", "الفقرة الصدرية ٥"], ["t6", 0, "b", "T6 vertebra", "الفقرة الصدرية ٦"],
      ["t7", 0, "b", "T7 vertebra", "الفقرة الصدرية ٧"], ["t8", 0, "b", "T8 vertebra", "الفقرة الصدرية ٨"], ["t9", 0, "b", "T9 vertebra", "الفقرة الصدرية ٩"],
      ["t10", 0, "b", "T10 vertebra", "الفقرة الصدرية ١٠"], ["t11", 0, "b", "T11 vertebra", "الفقرة الصدرية ١١"], ["t12", 0, "b", "T12 vertebra", "الفقرة الصدرية ١٢"],
      ["l1", 0, "b", "L1 vertebra", "الفقرة القطنية ١"], ["l2", 0, "b", "L2 vertebra", "الفقرة القطنية ٢"], ["l3", 0, "b", "L3 vertebra", "الفقرة القطنية ٣"],
      ["l4", 0, "b", "L4 vertebra", "الفقرة القطنية ٤"], ["l5", 0, "b", "L5 vertebra", "الفقرة القطنية ٥"],
      ["sacrum", 0, "b", "Sacrum and tailbone", "العجز والعصعص"],
      ["clavicle", 1, "f", "Collarbone", "الترقوة"], ["scapula", 1, "b", "Shoulder blade", "لوح الكتف"], ["sternum", 0, "f", "Breastbone", "عظمة القص"],
      ["ribs", 1, "fb", "Ribs", "الأضلاع"], ["shoulder", 1, "fb", "Shoulder joint", "مفصل الكتف"], ["humerus", 1, "fb", "Upper arm bone", "عظم العضد"],
      ["elbow", 1, "fb", "Elbow", "المرفق"], ["forearm", 1, "fb", "Forearm bones", "عظام الساعد"], ["wrist", 1, "fb", "Wrist", "الرسغ"],
      ["hand", 1, "fb", "Hand and fingers", "اليد والأصابع"], ["pelvis", 0, "fb", "Pelvis", "الحوض"], ["hip", 1, "fb", "Hip joint", "مفصل الورك"],
      ["femur", 1, "fb", "Thigh bone", "عظم الفخذ"], ["knee", 1, "fb", "Knee", "الركبة"], ["shin", 1, "fb", "Shin bones", "عظام الساق"],
      ["ankle", 1, "fb", "Ankle", "الكاحل"], ["foot", 1, "fb", "Foot and toes", "القدم والأصابع"],
    ],
    organ: [
      ["brain", 0, "f", "Brain", "الدماغ"], ["eyes", 0, "f", "Eyes", "العينان"], ["ears", 0, "f", "Ears", "الأذنان"], ["nose", 0, "f", "Nose and sinuses", "الأنف والجيوب"],
      ["mouth", 0, "f", "Mouth and teeth", "الفم والأسنان"], ["throat", 0, "f", "Throat", "الحلق"], ["thyroid", 0, "f", "Thyroid", "الغدة الدرقية"],
      ["lungs", 1, "f", "Lungs", "الرئتان"], ["heart", 0, "f", "Heart", "القلب"], ["liver", 0, "f", "Liver", "الكبد"], ["gallbladder", 0, "f", "Gallbladder", "المرارة"],
      ["stomach", 0, "f", "Stomach", "المعدة"], ["pancreas", 0, "f", "Pancreas", "البنكرياس"], ["spleen", 0, "f", "Spleen", "الطحال"],
      ["kidneys", 1, "b", "Kidneys", "الكليتان"], ["intestines", 0, "f", "Intestines", "الأمعاء"], ["bladder", 0, "f", "Bladder", "المثانة"],
      ["reproductive", 0, "f", "Reproductive organs", "الأعضاء التناسلية"], ["blood", 0, "f", "Blood and vessels", "الدم والأوعية"], ["skin", 0, "fb", "Skin (whole)", "الجلد"],
    ],
    // outer: archived in V2.9.2 (tools/anatomy/archive/outer_layer.js); its regions are retired in the database
  };
  var SIDE = { l: ["left", "اليسرى"], r: ["right", "اليمنى"] };
  var list = [{ id: "any.whole_body", layer: "any", part: "whole_body", side: null, view: "fb", en: "Whole body", ar: "الجسم كله" }];
  Object.keys(L).forEach(function (layer) {
    L[layer].forEach(function (p, i) {
      var base = { layer: layer, part: p[0], view: p[2], pos: i };
      if (!p[1]) list.push(Object.assign({ id: layer + "." + p[0], side: null, en: p[3], ar: p[4] }, base));
      else ["l", "r"].forEach(function (s) { list.push(Object.assign({ id: layer + "." + p[0] + "." + s, side: s, en: p[3] + ", " + SIDE[s][0], ar: p[4] + " " + SIDE[s][1] }, base)); });
    });
  });
  var R = { LAYERS: ["muscle", "skeleton", "organ"], list: list, byId: {} };
  /* V2.9.2: the surface regions (skin-level notes) and the direction their surface faces: front, back, medial (toward
     the body's midline), lateral (away from it) or up. Muscle groups have one too, so any muscle note's pin sits on the
     outside of the muscle layer. */
  R.SURFACE = ["head", "face", "upper_back", "upper_arm", "elbow", "hand", "hip", "groin", "thigh_front", "thigh_inner", "thigh_outer", "thigh_back", "knee", "shin", "ankle", "foot"];
  R.FACING = { head: "up", face: "front", upper_back: "back", upper_arm: "lateral", elbow: "back", hand: "front", hip: "lateral", groin: "front",
    thigh_front: "front", thigh_inner: "medial", thigh_outer: "lateral", thigh_back: "back", knee: "front", shin: "front", ankle: "front", foot: "up",
    chest: "front", shoulders: "lateral", rear: "back", traps: "back", lats: "back", lower_back: "back", biceps: "front", triceps: "back", forearms: "front",
    abs: "front", obliques: "lateral", glutes: "back", quads: "front", hamstrings: "back", adductors: "medial", calves: "back", neck: "front" };
  list.forEach(function (r) { R.byId[r.id] = r; });
  R.has = function (id) { return !!R.byId[id]; };
  R.label = function (id, lang) { var r = R.byId[id]; return r ? (lang === "ar" ? r.ar : r.en) : id; };
  if (typeof module !== "undefined" && module.exports) module.exports = R;
  root.PPBodyRegions = R;
})(typeof globalThis !== "undefined" ? globalThis : this);

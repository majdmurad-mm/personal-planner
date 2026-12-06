/* ARCHIVED in Planner V2.9.2 (not loaded anywhere). The outer (skin) layer of the body: its 2D region list, its
   region → 3D part map and its 2D figure shapes. It did not match the 3D model (one MakeHuman mesh, archived earlier),
   so skin notes ended up inside the body (a hip-joint capsule, the bladder). The muscle layer is now the body's surface;
   see the muscle surface regions in shared/body_regions.js and DECISIONS.md "V2.9.2 — Health". Kept for reference. */

// ---- shared/body_regions.js (outer layer) ----
    outer: [
      ["scalp", 0, "fb", "Scalp", "فروة الرأس"], ["face", 0, "f", "Face", "الوجه"], ["neck", 0, "fb", "Neck", "الرقبة"],
      ["chest", 0, "f", "Chest", "الصدر"], ["belly", 0, "f", "Belly", "البطن"], ["upper_back", 0, "b", "Upper back", "أعلى الظهر"], ["lower_back", 0, "b", "Lower back", "أسفل الظهر"],
      ["shoulder", 1, "fb", "Shoulder", "الكتف"], ["upper_arm", 1, "fb", "Upper arm", "العضد"], ["elbow", 1, "fb", "Elbow", "المرفق"], ["forearm", 1, "fb", "Forearm", "الساعد"],
      ["hand", 1, "fb", "Hand", "اليد"], ["hip", 1, "fb", "Hip", "الورك"], ["groin", 0, "f", "Groin", "الأربية"], ["buttock", 1, "b", "Buttock", "الأرداف"],
      ["thigh", 1, "fb", "Thigh", "الفخذ"], ["knee", 1, "fb", "Knee", "الركبة"], ["shin", 1, "fb", "Shin and calf", "الساق"], ["ankle", 1, "fb", "Ankle", "الكاحل"],
      ["foot", 1, "fb", "Foot", "القدم"],
    ],

// ---- shared/region_parts.js (outer regions; the inner part each pinned to) ----
    "outer.scalp": ["Body", A, "Frontal bone"], "outer.face": ["Body", C, "Nasal septal cartilage"], "outer.neck": ["Body", C, "Vertebra C4"], "outer.chest": ["Body", C, "Body of sternum"],
    "outer.belly": ["Body", C, "Transverse colon"], "outer.upper_back": ["Body", C, "Vertebra T5"], "outer.lower_back": ["Body", C, "Vertebra L3"], "outer.groin": ["Body", C, "Urinary bladder"],
    "outer.shoulder": ["Body", C, "Articular capsule of glenohumeral joint"], "outer.upper_arm": ["Body", C, "Humerus"], "outer.elbow": ["Body", C, "Articular capsule of elbow joint"],
    "outer.forearm": ["Body", C, "Radius"], "outer.hand": ["Body", C, "Third metacarpal bone"], "outer.hip": ["Body", C, "Articular capsule of hip joint"], "outer.buttock": ["Body", C, "Gluteus maximus muscle"],
    "outer.thigh": ["Body", C, "Femur"], "outer.knee": ["Body", C, "Patella"], "outer.shin": ["Body", C, "Tibia"], "outer.ankle": ["Body", C, "Talus"], "outer.foot": ["Body", C, "Third metatarsal bone"]

// ---- health/figure.js (2D outer shapes) ----
  var torsoClip = TORSO; // outer torso patches are clipped to the torso
  var outerLimbs = [
    ["shoulder", "S", [circ(60, 95, 10)]], ["upper_arm", "S", [cap.apply(null, LIMB.upperArm)]], ["elbow", "S", [circ(50, 164, 7.6)]],
    ["forearm", "S", [cap.apply(null, LIMB.forearm)]], ["hand", "S", [ell(42, 250, 6.5, 13)]],
    ["thigh", "S", [cap(84, 252, 15, 86, 320, 10)]], ["knee", "S", [circ(86, 330, 10)]], ["shin", "S", [cap.apply(null, LIMB.shin)]],
    ["ankle", "S", [circ(88, 409.5, 6.2)]], ["foot", "S", [ell(86, 421, 8.5, 7)]],
  ];
  V.outer = {
    f: [["scalp", "U", ["M79,32Q80,15 100,15Q120,15 121,32Q110,24 100,24Q90,24 79,32Z"]], ["face", "U", ["M79,34Q90,26 100,26Q110,26 121,34Q121,56 112,63Q100,70 88,63Q79,56 79,34Z"]],
      ["neck", "U", [rr(90, 64, 20, 21, 4)]], ["chest", "U", ["M64,88Q100,78 136,88L133,150L67,150Z"], "torso"], ["belly", "U", ["M67,150L133,150Q126,190 129,214L71,214Q74,190 67,150Z"], "torso"],
      ["hip", "S", ["M71,214L86,214L84,236Q76,240 68,240Z"]], ["groin", "U", ["M86,214L114,214L116,238Q100,252 84,238Z"]]].concat(outerLimbs),
    b: [["scalp", "U", [ell(100, 40, 21, 25)]], ["neck", "U", [rr(90, 64, 20, 21, 4)]],
      ["upper_back", "U", ["M64,88Q100,78 136,88L133,158L67,158Z"], "torso"], ["lower_back", "U", ["M67,158L133,158Q127,190 129,214L71,214Q73,190 67,158Z"], "torso"],
      ["hip", "S", ["M71,214L76,214L74,238L68,240Z"]], ["buttock", "S", ["M76,214L99.5,214L99.5,250Q90,262 80,258Q72,250 74,238Z"]]].concat(outerLimbs),
  };

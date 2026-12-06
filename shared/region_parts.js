/* 2D body regions → 3D parts. Used once to move notes from the 2D figure to the 3D body (step 5), and by the
   connector to turn "note on my left knee" into a part. One entry per region in shared/body_regions.js.
   Names are Z-Anatomy clear names without the side; a region ending in .l / .r adds ", left" / ", right".
     part  the 3D part the note pins to
     at    (archived outer regions only) the inner part the note pinned to. The outer body (one MakeHuman mesh, "Body") is no
           longer shown since the Health redesign, so an outer region resolves to that inner part.
     (thigh_front / thigh_inner / thigh_back share their part with quads / adductors / hamstrings, so they are "approx":
     the part's own region stays the muscle group)
     fit   "clear"  the region is that part (a bone, an organ, a joint, a muscle group's main muscle)
           "approx" the region spans several parts; the note goes to a representative one and the owner checks it
           "none"   nothing in the models matches (left out for licence reasons, or not a single place)
   Every name is checked against the models by _Memory/tests/regionparts_test.js. */
(function (root) {
  var C = "clear", A = "approx";
  var T = {
    // muscles: the group's main muscle (the muscle table in shared/muscle_parts.js links the rest)
    "muscle.chest": ["Sternocostal head of pectoralis major muscle", C], "muscle.shoulders": ["Acromial part of deltoid muscle", C], "muscle.rear": ["Scapular spinal part of deltoid muscle", C],
    "muscle.traps": ["Descending part of trapezius muscle", C], "muscle.lats": ["Latissimus dorsi muscle", C], "muscle.lower_back": ["Longissimus thoracis muscle", C],
    "muscle.biceps": ["Long head of biceps brachii", C], "muscle.triceps": ["Long head of triceps brachii", C], "muscle.forearms": ["Brachioradialis muscle", C],
    "muscle.abs": ["Rectus abdominis muscle, right", C], "muscle.obliques": ["External abdominal oblique muscle", C], "muscle.glutes": ["Gluteus maximus muscle", C],
    "muscle.quads": ["Rectus femoris muscle", C], "muscle.hamstrings": ["Long head of biceps femoris", C], "muscle.adductors": ["Adductor longus", C],
    "muscle.calves": ["Medial head of gastrocnemius", C], "muscle.neck": ["Sternocleidomastoid muscle, right", A],
    // skeleton
    "skeleton.skull": ["Frontal bone", A], "skeleton.jaw": ["Mandible", C],
    "skeleton.cervical": ["Vertebra C4", A], "skeleton.thoracic": ["Vertebra T7", A], "skeleton.lumbar": ["Vertebra L3", A],
    "skeleton.c1": ["Atlas (C1)", C], "skeleton.c2": ["Axis (C2)", C], "skeleton.c3": ["Vertebra C3", C], "skeleton.c4": ["Vertebra C4", C], "skeleton.c5": ["Vertebra C5", C], "skeleton.c6": ["Vertebra C6", C], "skeleton.c7": ["Vertebra C7", C],
    "skeleton.t1": ["Vertebra T1", C], "skeleton.t2": ["Vertebra T2", C], "skeleton.t3": ["Vertebra T3", C], "skeleton.t4": ["Vertebra T4", C], "skeleton.t5": ["Vertebra T5", C], "skeleton.t6": ["Vertebra T6", C],
    "skeleton.t7": ["Vertebra T7", C], "skeleton.t8": ["Vertebra T8", C], "skeleton.t9": ["Vertebra T9", C], "skeleton.t10": ["Vertebra T10", C], "skeleton.t11": ["Vertebra T11", C], "skeleton.t12": ["Vertebra T12", C],
    "skeleton.l1": ["Vertebra L1", C], "skeleton.l2": ["Vertebra L2", C], "skeleton.l3": ["Vertebra L3", C], "skeleton.l4": ["Vertebra L4", C], "skeleton.l5": ["Vertebra L5", C],
    "skeleton.sacrum": ["Sacrum", C], "skeleton.clavicle": ["Clavicle", C], "skeleton.scapula": ["Scapula", C], "skeleton.sternum": ["Body of sternum", C], "skeleton.ribs": ["Sixth rib", A],
    "skeleton.shoulder": ["Articular capsule of glenohumeral joint", C], "skeleton.humerus": ["Humerus", C], "skeleton.elbow": ["Articular capsule of elbow joint", C],
    "skeleton.forearm": ["Radius", A], "skeleton.wrist": ["Lunate bone", A], "skeleton.hand": ["Third metacarpal bone", A],
    "skeleton.pelvis": ["Hip bone, right", A], "skeleton.hip": ["Articular capsule of hip joint", C], "skeleton.femur": ["Femur", C], "skeleton.knee": ["Patella", C],
    "skeleton.shin": ["Tibia", A], "skeleton.ankle": ["Talus", C], "skeleton.foot": ["Third metatarsal bone", A],
    // organs
    "organ.brain": ["Middle frontal gyrus, left", A], "organ.eyes": ["Sclera, right", A], "organ.nose": ["Nasal septal cartilage", C], "organ.mouth": ["Tongue", A],
    "organ.throat": ["Oropharynx", C], "organ.thyroid": ["Thyroid gland", C], "organ.lungs": ["Inferior lobe of lung", A], "organ.heart": ["Ventricle, left", A],
    "organ.liver": ["Liver", C], "organ.gallbladder": ["Gallbladder", C], "organ.stomach": ["Stomach", C], "organ.pancreas": ["Pancreas", C], "organ.spleen": ["Spleen", C],
    "organ.intestines": ["Transverse colon", A], "organ.bladder": ["Urinary bladder", C], "organ.reproductive": ["Prostate", A],
    // V2.9.2: muscle surface regions (skin-level notes); the outer body regions are archived (tools/anatomy/archive/outer_layer.js)
    "muscle.head": ["Epicranial aponeurosis, right", A], "muscle.face": ["Zygomaticus major muscle, right", A], "muscle.upper_back": ["Transverse part of trapezius muscle, right", A],
    "muscle.upper_arm": ["Lateral head of triceps brachii", C], "muscle.elbow": ["Anconeus muscle", C], "muscle.hand": ["Abductor pollicis brevis", A],
    "muscle.hip": ["Gluteus medius muscle", C], "muscle.groin": ["Pectineus muscle", C],
    "muscle.thigh_front": ["Rectus femoris muscle", A], "muscle.thigh_inner": ["Adductor longus", A], "muscle.thigh_outer": ["Vastus lateralis muscle", C], "muscle.thigh_back": ["Long head of biceps femoris", A],
    "muscle.knee": ["Subfacial prepatellar bursa", C], "muscle.shin": ["Tibialis anterior muscle", C], "muscle.ankle": ["Tendon sheath of tibialis anterior", A], "muscle.foot": ["Extensor digitorum brevis", C]
  };
  // nothing in the models matches: left out for licence reasons (inner ear, kidneys) or not one place
  var NONE = { "organ.ears": "the inner-ear models are left out (licence)", "organ.kidneys": "the kidney models are left out (licence)", "organ.blood": "blood and vessels are everywhere, not one part",
    "organ.skin": "the whole skin, not one part", "any.whole_body": "the whole body, not one part" };
  var SIDED_PARTS = /, (left|right)$/;
  /* region id → { part, at, fit, side } with clear names, or { fit: "none", why } */
  function forRegion(id) {
    var m = /^(.*?)(?:\.(l|r))?$/.exec(String(id)), base = m[1], side = m[2] === "l" ? "left" : m[2] === "r" ? "right" : null;
    if (NONE[base]) return { fit: "none", why: NONE[base] };
    var t = T[base]; if (!t) return { fit: "none", why: "unknown region" };
    var add = function (n) { return !n || n === "Body" || SIDED_PARTS.test(n) || !side ? n : n + ", " + side; };
    if (t[0] === "Body" && t[2]) return { part: add(t[2]), at: null, fit: t[1], side: side, outer: true };   // the nearest inner part
    return { part: add(t[0]), at: t[2] ? add(t[2]) : null, fit: t[1], side: side };
  }
  var api = { TABLE: T, NONE: NONE, forRegion: forRegion };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PPRegionParts = api;
})(typeof self !== "undefined" ? self : this);

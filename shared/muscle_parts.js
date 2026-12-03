/* Muscle groups → 3D muscles. The single table that joins training load (Hevy) to the 3D body.
   Keys are the planner's muscle keys (MUSCLE_KEYS in planner-mcp, the muscle regions in shared/body_regions.js);
   Hevy's own names reach these keys through MUSCLE_ALIAS in planner-mcp (abdominals → abs, quadriceps → quads,
   upper_back → lats, abductors → glutes …).
   Values are Z-Anatomy part names without the side; the 3D body adds ", left" / ", right" itself. Every name must
   exist in the models' parts.json (checked by _Memory/tests/muscleparts_test.js).
   main = the muscles that do the work in that group (coloured at full strength);
   also = helpers that sit inside the group in the atlas (coloured more softly). */
(function (root) {
  var G = {
    chest:      { main: ["Sternocostal head of pectoralis major muscle", "Clavicular head of pectoralis major muscle", "(Abdominal part of pectoralis major muscle)"], also: ["Pectoralis minor muscle", "Serratus anterior muscle"] },
    shoulders:  { main: ["Clavicular part of deltoid muscle", "Acromial part of deltoid muscle"], also: ["Supraspinatus muscle"] },
    rear:       { main: ["Scapular spinal part of deltoid muscle"], also: ["Infraspinatus muscle", "Teres minor muscle"] },
    traps:      { main: ["Descending part of trapezius muscle", "Transverse part of trapezius muscle", "Ascending part of trapezius muscle"], also: ["Levator scapulae"] },
    lats:       { main: ["Latissimus dorsi muscle"], also: ["Teres major muscle", "Rhomboid major muscle", "Rhomboid minor muscle"] },
    lower_back: { main: ["Iliocostalis lumborum muscle", "Longissimus thoracis muscle", "Multifidus lumborum muscle"], also: ["Iliocostalis thoracis muscle", "Spinalis thoracis muscle", "Quadratus lumborum muscle"] },
    biceps:     { main: ["Long head of biceps brachii", "Short head of biceps brachii"], also: ["Brachialis muscle", "Coracobrachialis muscle"] },
    triceps:    { main: ["Long head of triceps brachii", "Lateral head of triceps brachii", "Medial head of triceps brachii"], also: ["Anconeus muscle"] },
    forearms:   { main: ["Brachioradialis muscle", "Flexor carpi radialis", "Palmaris longus muscle", "Humeral head of flexor carpi ulnaris", "Ulnar head of flexor carpi ulnaris",
                         "Humero-ulnar head of flexor digitorum superficialis", "Radial head of flexor digitorum superficialis", "Extensor carpi radialis longus", "Extensor carpi radialis brevis",
                         "Extensor digitorum", "Humeral head of extensor carpi ulnaris", "Ulnar head of extensor carpi ulnaris"],
                  also: ["Flexor digitorum profundus", "Flexor pollicis longus", "Pronator quadratus", "Superficial head of pronator teres", "Deep head of pronator teres", "Supinator"] },
    abs:        { main: ["Rectus abdominis muscle"], also: ["Pyramidalis muscle", "Transversus abdominis muscle"] },
    obliques:   { main: ["External abdominal oblique muscle", "Internal abdominal oblique muscle"], also: [] },
    quads:      { main: ["Rectus femoris muscle", "Vastus lateralis muscle", "Vastus medialis muscle", "Vastus intermedius muscle"], also: [] },
    hamstrings: { main: ["Long head of biceps femoris", "Short head of biceps femoris", "Semitendinosus muscle", "Semimembranosus muscle"], also: [] },
    glutes:     { main: ["Gluteus maximus muscle", "Gluteus medius muscle"], also: ["Gluteus minimus muscle", "Piriformis muscle"] },
    adductors:  { main: ["Adductor magnus", "Adductor longus", "Adductor brevis"], also: ["Gracilis muscle", "Pectineus muscle"] },
    calves:     { main: ["Medial head of gastrocnemius", "Lateral head of gastrocnemius", "Soleus muscle"], also: ["Plantaris muscle"] },
    neck:       { main: ["Sternocleidomastoid muscle"], also: ["Splenius capitis muscle", "Splenius colli muscle"] }
  };
  /* parts of one group, by full Z-Anatomy name: [{ name, weight }] with weight 1 for main and 0.5 for helpers */
  function partsOf(key, side) {
    var g = G[key]; if (!g) return [];
    var sides = side ? [side] : ["left", "right"], out = [];
    [[g.main, 1], [g.also, 0.5]].forEach(function (x) { x[0].forEach(function (n) { sides.forEach(function (s) { out.push({ name: n + ", " + s, base: n, weight: x[1] }); }); }); });
    return out;
  }
  /* reverse lookup: Z-Anatomy name (with or without side) → group key */
  var BY = {}; Object.keys(G).forEach(function (k) { G[k].main.concat(G[k].also).forEach(function (n) { BY[n] = k; }); });
  function groupOf(name) { return BY[String(name).replace(/, (left|right)$/, "")] || null; }
  var api = { GROUPS: G, partsOf: partsOf, groupOf: groupOf };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.PPMuscleParts = api;
})(typeof self !== "undefined" ? self : this);

// assembly.js - the order version 2 goes together in. Read by tools/fit_check.js, which lowers each group straight down
// onto what is already in the box and reports anything in its way.
//   ids:   parts that go in together as one group
//   first: parts joined to the group beforehand, [part, [what it goes into], 'up' (from below) or 'down']
//   slide: the part is lowered beside its place and pushed in level
// FLEX: pairs where something has to give for the part to pass, what gives, and how much overlap that accounts for.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.DBAssembly = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const ORDER = [
    { ids: ['frame'] },
    { ids: ['rockA', 'sprA', 'pinA'], first: [['pinA', ['rockA'], 'up']] },   // pin A up through the rocker's elbow, then rocker onto its post, spring eye onto its post
    { ids: ['foreA'] },                                                       // pressed onto pin A
    { ids: ['shaft'] },
    { ids: ['camA'] },                                                        // hold rocker A's nose back while it goes down
    { ids: ['plate'] },                                                       // clicks under the three hooks
    { ids: ['rockB', 'sprB'] },
    { ids: ['foreB'], slide: true },                                           // pushed in level between the two eyes of rocker B's fork; pin B joins them later
    { ids: ['tube'] },                                                        // through both rings
    { ids: ['camB'] },
    { ids: ['camC'] },
    { ids: ['rockC'] },
    { ids: ['postMid'] },                                                     // ring over the shaft, down onto cam C
    { ids: ['track'] },                                                       // before the idler gear, whose large wheel is over its tab
    { ids: ['pinB'] },                                                        // down through the slot and the upper eye, pressed through forearm B into the lower eye
    { ids: ['gearCam'] },
    { ids: ['gearMid'] },
    { ids: ['spacer'] },
    { ids: ['lid', 'gearCrank', 'handle'], first: [['gearCrank', ['lid'], 'up'], ['handle', ['lid', 'gearCrank'], 'down']] },
  ];
  const FLEX = [
    // [part, part, what gives, the most overlap in plan (mm2) that this explains]
    ['plate', 'frame', 'the hooks bend to the wall and spring back over the plate', 12],
    ['lid', 'frame', 'the snap arms bend inward and spring out into the pockets', 16],
    ['sprA', 'frame', 'the eye goes over the lip while the spring is slack, the pull seats it under the lip', 0.6],
    ['sprB', 'plate', 'the eye goes over the lip while the spring is slack, the pull seats it under the lip', 0.6],
  ];
  // Parts whose weight is not over what they lie on, and what keeps them level all the same. (The check cannot tilt a part, so it
  // cannot see this for itself: every line here is a claim, with the play it was worked out from.)
  const HANG = [
    ['foreA', 'pin A holds it: the rocker is between the pin\'s head and the forearm with 0.25 mm of play, about 1 mm up or down at the pen ring'],
    ['foreB', 'pin B stands in two eyes of rocker B 12 mm apart (0.2 and 0.25 mm of play): about 1 mm at the pen ring'],
    ['gearCrank', 'the shaft runs 6.4 mm deep in the lid and its pedestal, between the collar below and the handle above (0.3 mm of play)'],
    ['camA', 'it is on the cam shaft: a bore 10 mm long with 0.15 mm of play'],
    ['camB', 'it is on the cam shaft: a bore 15 mm long with 0.15 mm of play'],
    ['camC', 'it is on the cam shaft and lies flat on cam B'],
  ];
  return { ORDER, FLEX, HANG };
});

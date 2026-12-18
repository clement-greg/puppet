// What a show is made of, shared by the editor (app.js) and the MCP server (mcp/looks.mjs, mcp/catalog.mjs), so the two never drift.
// Plain data only: no DOM, no state. Add a transition, effect, look, event, font or shape here and both sides see it.
// The labels and help are the editor's; the MCP server strips what it doesn't need.

// ---- Stage spots: where a puppet can stand ([move left], [appear topRight]) ----
export const STAGE_SPOTS = ['topLeft', 'topCenter', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottomCenter', 'bottomRight'];

// ---- Keyframes: the eases between two keys, and the limits of the basic properties ----
export const EASES = { linear: (u) => u, in: (u) => u * u, out: (u) => 1 - (1 - u) * (1 - u), inout: (u) => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u)), hold: (u) => (u < 1 ? 0 : 1) };
export const LIMITS = { x: [-0.25, 1.25], y: [-0.25, 1.25], rot: [-3600, 3600], opacity: [0, 100] };

// ---- Layer looks and effects: a text's or a shape's own properties, and the effects any layer can have (item.fx) ----
export const PXH = ' (px on a 1000 px wide stage)';
export const XPROPS = {
  fill: { label: 'Fill', type: 'color', field: 'fill', dflt: '#e8742f', on: ['shape', 'path'], optional: true, help: 'The colour inside the shape (a drawn line is filled as if its ends were joined)' },
  stroke: { label: 'Line', type: 'color', field: 'stroke', dflt: '#1d1a17', on: ['shape', 'path'], optional: true, help: 'The colour of the line' },
  strokeW: { label: 'Line width', type: 'num', field: 'strokeW', dflt: 2, lim: [0, 20], step: 0.5, unit: '', on: 'shape', help: 'How thick the line is, in hundredths of the shape\'s width' },
  pts: { label: 'Path', type: 'pts', field: 'pts', dflt: [], on: ['path', 'vector'], help: 'The line\'s points. Start the stopwatch, move the playhead, then edit the points (double-click the line) and a keyframe of the whole shape is set there: the points move from one shape to the next' },
  lineW: { label: 'Line width', type: 'num', field: 'strokeW', dflt: 6, lim: [0, 200], step: 0.5, unit: 'px', on: 'path', help: 'How thick the line is' + ' (px on a 1000 px wide stage; scaling the drawing doesn\'t change it)' },
  trimStart: { label: 'Trim start', type: 'num', field: 'trimStart', dflt: 0, lim: [0, 100], step: 0.5, unit: '%', on: ['path', 'vector'], help: 'Where the visible part of the line begins, as a percent of its length. Keyframe it (with Trim end) to make the line draw on or wipe away' },
  trimEnd: { label: 'Trim end', type: 'num', field: 'trimEnd', dflt: 100, lim: [0, 100], step: 0.5, unit: '%', on: ['path', 'vector'], help: 'Where the visible part of the line ends, as a percent of its length. Keyframe it from 0 to 100 to draw the line on' },
  trimOffset: { label: 'Trim offset', type: 'num', field: 'trimOffset', dflt: 0, lim: [-10000, 10000], step: 1, unit: '%', on: ['path', 'vector'], help: 'Slides the visible part along the line (100 is once along it; it wraps round). Animate it to send a dash travelling along the path' },
  dashOffset: { label: 'Dash offset', type: 'num', field: 'dashOffset', dflt: 0, lim: [-100000, 100000], step: 0.5, unit: '', on: ['path', 'vector'], help: 'Slides the dashes along the line, in line widths. Animate it for marching ants' },
  color: { label: 'Colour', type: 'color', field: 'color', dflt: '#ffffff', on: 'text', help: 'The colour of the letters' },
  size: { label: 'Size', type: 'num', field: 'size', dflt: 12, lim: [1, 80], step: 0.5, unit: '', on: 'text', help: 'How tall the letters are, as a percent of the box\'s width (Scale makes the whole box bigger or smaller)' },
  outline: { label: 'Outline', type: 'color', field: 'outline', dflt: '#1d1a17', on: 'text', optional: true, help: 'A border round the letters, so they read on any picture' },
  bg: { label: 'Box', type: 'color', field: 'bg', dflt: '#ffffff', on: 'text', optional: true, help: 'A coloured box behind the words' },
  spacing: { label: 'Spacing', type: 'num', field: 'spacing', dflt: 0, lim: [-20, 150], step: 1, unit: '%', on: 'text', help: 'Room between the letters, as a percent of their size. Animate it to spread a title out' },
  grow: { label: 'Grow', type: 'num', field: 'grow', dflt: 100, lim: [0, 100], step: 1, unit: '%', on: 'chart', help: 'How much of the chart is there: bars rise, a line draws itself, a pie sweeps round. Keyframe it from 0 to 100 to time it yourself (it then takes the place of Grow in)' },
  round: { label: 'Roundness', type: 'num', field: 'round', dflt: 0, lim: [0, 100], step: 1, unit: '%', on: 'chart', help: 'How rounded the ends of the bars are (bar and stacked bar charts, flat or 3D): 0 is square, 100 is fully round' },
  depth: { label: 'Depth', type: 'num', field: 'depth', dflt: 100, lim: [0, 400], step: 5, unit: '%', on: 'chart', d3: true, help: 'How deep the 3D chart is: 100 is the usual depth, 0 flat, 200 twice as deep. Only for 3D charts' },
  cardBg: { label: 'Background', type: 'color', field: 'bg', dflt: '#ffffff', on: 'chart', optional: true, help: 'The card behind the chart. Untick for none: the chart sits straight on the stage' },
  cardAlpha: { label: 'Background opacity', type: 'num', field: 'bgAlpha', dflt: 100, lim: [0, 100], step: 1, unit: '%', on: 'chart', help: 'How solid the background is: 100 is solid, less lets the stage show through' },
  cardBorder: { label: 'Border', type: 'color', field: 'border', dflt: '#1d1a17', on: 'chart', optional: true, help: 'A line round the card. Untick for none' },
  cardBorderW: { label: 'Border width', type: 'num', field: 'borderW', dflt: 1, lim: [0, 20], step: 0.5, unit: '', on: 'chart', help: 'How thick the border is, in hundredths of the chart\'s width' },
  reveal: { label: 'Reveal', type: 'num', field: 'reveal', dflt: 100, lim: [0, 100], step: 1, unit: '%', on: 'text', help: 'How much of the text shows, letter by letter. Keyframe it from 0 to 100 to type it out' },
  scaleY: { label: 'Scale Y', type: 'num', field: 'scaleY', dflt: 100, lim: [-300, 300], step: 1, unit: '%', dim: true, help: 'How tall it is, apart from its width (Scale X): a percentage, like Scale. Negative flips it upside down. 🔗 on Scale links the two again' },
  shadowColor: { label: 'Colour', type: 'color', fx: 'shadow', dflt: '#000000', help: 'The shadow\'s colour' },
  shadowAlpha: { label: 'Strength', type: 'num', fx: 'shadow', dflt: 55, lim: [0, 100], step: 1, unit: '%', help: 'How dark the shadow is' },
  shadowBlur: { label: 'Softness', type: 'num', fx: 'shadow', dflt: 12, lim: [0, 200], step: 1, unit: 'px', help: 'How blurred the shadow\'s edge is' + PXH },
  shadowX: { label: 'Offset X', type: 'num', fx: 'shadow', dflt: 8, lim: [-400, 400], step: 1, unit: 'px', help: 'How far right the shadow falls (left if negative)' + PXH },
  shadowY: { label: 'Offset Y', type: 'num', fx: 'shadow', dflt: 10, lim: [-400, 400], step: 1, unit: 'px', help: 'How far down the shadow falls (up if negative)' + PXH },
  glowColor: { label: 'Colour', type: 'color', fx: 'glow', dflt: '#ffd76a', help: 'The glow\'s colour' },
  glow: { label: 'Size', type: 'num', fx: 'glow', dflt: 18, lim: [0, 300], step: 1, unit: 'px', help: 'How far the glow spreads' + PXH },
  blur: { label: 'Blur', type: 'num', fx: 'blur', dflt: 6, lim: [0, 200], step: 0.5, unit: 'px', help: 'Out of focus: animate it to bring something into focus, or to fade it into the distance' + PXH },
  brightness: { label: 'Brightness', type: 'num', fx: 'brightness', dflt: 130, lim: [0, 400], step: 1, unit: '%', help: '100 is as it is; less is darker (0 is black), more is brighter' },
  contrast: { label: 'Contrast', type: 'num', fx: 'contrast', dflt: 130, lim: [0, 400], step: 1, unit: '%', help: '100 is as it is; less is flatter, more is punchier' },
  saturate: { label: 'Saturation', type: 'num', fx: 'saturate', dflt: 160, lim: [0, 500], step: 1, unit: '%', help: '100 is as it is; 0 is grey, more is more vivid' },
  hue: { label: 'Hue shift', type: 'num', fx: 'hue', dflt: 90, lim: [-3600, 3600], step: 1, unit: '°', help: 'Turns every colour round the colour wheel. Animate it past 360 for a rainbow cycle' },
  grayscale: { label: 'Greyscale', type: 'num', fx: 'grayscale', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'Drains the colour: 100 is black and white' },
  sepia: { label: 'Sepia', type: 'num', fx: 'sepia', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'An old-photo brown tint' },
  invert: { label: 'Invert', type: 'num', fx: 'invert', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'A photo negative: 100 is fully inverted, 50 is grey' },
  boil: { label: 'Wobble', type: 'num', fx: 'boil', dflt: 3, lim: [0, 40], step: 0.5, unit: 'px', help: 'How far the lines wander: a hand-drawn look, as if each frame were traced again. 2 to 4 is subtle' + PXH },
  boilSize: { label: 'Wiggle size', type: 'num', fx: 'boil', dflt: 30, lim: [4, 400], step: 1, unit: 'px', help: 'How long each kink in the line is: small is jittery, large is a slow wave' + PXH },
  stickerColor: { label: 'Colour', type: 'color', fx: 'sticker', dflt: '#ffffff', help: 'The outline\'s colour' },
  sticker: { label: 'Width', type: 'num', fx: 'sticker', dflt: 6, lim: [0, 60], step: 0.5, unit: 'px', help: 'How thick the outline round the whole shape is: a die-cut sticker look that stands out on a busy background' + PXH },
  spotX: { label: 'X', type: 'num', fx: 'spot', dflt: 50, lim: [-50, 150], step: 0.5, unit: '%', help: 'Where the middle of the pool of light is, across this layer: 0 is its left edge, 100 its right. Keyframe it to follow a puppet' },
  spotY: { label: 'Y', type: 'num', fx: 'spot', dflt: 45, lim: [-50, 150], step: 0.5, unit: '%', help: 'Where the middle of the pool of light is, down this layer: 0 is its top, 100 its bottom' },
  spotSize: { label: 'Size', type: 'num', fx: 'spot', dflt: 25, lim: [1, 150], step: 0.5, unit: '%', help: 'How wide the pool of light is: its radius, as a percent of this layer\'s width' },
  spotSoft: { label: 'Softness', type: 'num', fx: 'spot', dflt: 50, lim: [0, 100], step: 1, unit: '%', help: 'How gradual the edge of the pool is: 0 is a hard theatre spot, 100 a gentle glow' },
  spotDark: { label: 'Darkness', type: 'num', fx: 'spot', dflt: 70, lim: [0, 100], step: 1, unit: '%', help: 'How dark it is outside the pool: 0 is no change, 100 is black. Use it on the background, so the scene goes dark round the light' },
  spotColor: { label: 'Colour', type: 'color', fx: 'spot', dflt: '#fff4dc', help: 'The colour of the light: warm white for a stage spot, blue for moonlight' },
  ripple: { label: 'Strength', type: 'num', fx: 'ripple', dflt: 6, lim: [0, 80], step: 0.5, unit: 'px', help: 'How far the picture wavers: a little for heat haze, more for underwater or a dream' + PXH },
  rippleSize: { label: 'Wave size', type: 'num', fx: 'ripple', dflt: 60, lim: [5, 600], step: 1, unit: 'px', help: 'How big the swirls are: small shimmers, large rolls' + PXH },
  rippleSpeed: { label: 'Speed', type: 'num', fx: 'ripple', dflt: 1, lim: [0.1, 6], step: 0.1, unit: '×', help: 'How fast it flows' },
  shock: { label: 'Progress', type: 'num', fx: 'shock', dflt: 40, lim: [0, 100], step: 1, unit: '%', help: 'How far the ring has spread: keyframe it from 0 to 100 for a blast, an impact or a spell' },
  shockX: { label: 'X', type: 'num', fx: 'shock', dflt: 50, lim: [-50, 150], step: 0.5, unit: '%', help: 'Where it starts, across this layer: 0 is its left edge, 100 its right' },
  shockY: { label: 'Y', type: 'num', fx: 'shock', dflt: 50, lim: [-50, 150], step: 0.5, unit: '%', help: 'Where it starts, down this layer: 0 is its top, 100 its bottom' },
  shockSize: { label: 'Reach', type: 'num', fx: 'shock', dflt: 60, lim: [5, 200], step: 1, unit: '%', help: 'How far the ring goes by 100%, as a percent of the layer\'s size' },
  shockStrength: { label: 'Strength', type: 'num', fx: 'shock', dflt: 20, lim: [0, 120], step: 1, unit: 'px', help: 'How hard the ring bends what is under it (it fades as it spreads)' + PXH },
  mblur: { label: 'Length', type: 'num', fx: 'mblur', dflt: 24, lim: [0, 300], step: 1, unit: 'px', help: 'How far it smears: animate it with a fast move, then back to 0' + PXH },
  mblurAngle: { label: 'Angle', type: 'num', fx: 'mblur', dflt: 0, lim: [-360, 360], step: 1, unit: '°', help: 'Which way it smears: 0 is across, 90 up and down' },
  toon: { label: 'Levels', type: 'num', fx: 'toon', dflt: 4, lim: [2, 12], step: 1, unit: '', help: 'How many flat steps each colour is cut into: 2 or 3 is a poster, 5 or 6 a gentle cartoon look' },
  duo: { label: 'Amount', type: 'num', fx: 'duo', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far the colours are swapped for the two tones' },
  duoDark: { label: 'Darks', type: 'color', fx: 'duo', dflt: '#1f2a5c', help: 'The colour the darks become' },
  duoLight: { label: 'Lights', type: 'color', fx: 'duo', dflt: '#ffd98a', help: 'The colour the lights become' },
  halftone: { label: 'Dot size', type: 'num', fx: 'halftone', dflt: 8, lim: [3, 60], step: 0.5, unit: 'px', help: 'How far apart the printed dots are' + PXH },
  pixel: { label: 'Block size', type: 'num', fx: 'pixel', dflt: 8, lim: [2, 120], step: 1, unit: 'px', help: 'How big the pixels are. Animate it up and down for a retro-game moment' + PXH },
  holo: { label: 'Strength', type: 'num', fx: 'holo', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How much it looks like a flickering hologram' },
  holoColor: { label: 'Colour', type: 'color', fx: 'holo', dflt: '#5ff2ff', help: 'The hologram\'s tint' },
  silhouette: { label: 'Amount', type: 'num', fx: 'silhouette', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is filled in with one colour: keyframe it for a reveal, or a figure stepping out of the shadows' },
  silColor: { label: 'Colour', type: 'color', fx: 'silhouette', dflt: '#1d1a17', help: 'The silhouette\'s colour' },
  texture: { label: 'Strength', type: 'num', fx: 'texture', dflt: 45, lim: [0, 100], step: 1, unit: '%', help: 'How strongly the grain shows' },
  textureSize: { label: 'Grain', type: 'num', fx: 'texture', dflt: 3, lim: [0.5, 40], step: 0.5, unit: 'px', help: 'How coarse it is: small is paper, larger is felt' + PXH },
  bevel: { label: 'Depth', type: 'num', fx: 'bevel', dflt: 5, lim: [0, 40], step: 0.5, unit: 'px', help: 'How far in from the edges it is rounded and lit' + PXH },
  bevelAngle: { label: 'Light from', type: 'num', fx: 'bevel', dflt: 315, lim: [-360, 360], step: 1, unit: '°', help: 'Where the light comes from: 0 is above, 90 the right, 270 the left' },
  rim: { label: 'Width', type: 'num', fx: 'rim', dflt: 4, lim: [0, 40], step: 0.5, unit: 'px', help: 'How thick the lit edge is' + PXH },
  rimAngle: { label: 'Light from', type: 'num', fx: 'rim', dflt: 45, lim: [-360, 360], step: 1, unit: '°', help: 'Where the light comes from: 0 is above, 90 the right, 270 the left. Keyframe it to follow a spotlight' },
  rimColor: { label: 'Colour', type: 'color', fx: 'rim', dflt: '#fff1c2', help: 'The colour of the light' },
  boilRate: { label: 'Rate', type: 'num', fx: 'boil', dflt: 8, lim: [1, 30], step: 1, unit: 'fps', help: 'How many times a second the lines are traced again (animators boil at about 8 to 12)' },
  rgb: { label: 'Split', type: 'num', fx: 'rgb', dflt: 6, lim: [0, 80], step: 0.5, unit: 'px', help: 'How far the red and blue are pulled apart from the green: a little for a lens or a cheap screen, more for a glitch. Animate it for a hit' + PXH },
  rgbAngle: { label: 'Angle', type: 'num', fx: 'rgb', dflt: 0, lim: [-360, 360], step: 1, unit: '°', help: 'Which way they are pulled apart: 0 is across, 90 up and down' },
  overlay: { label: 'Amount', type: 'num', fx: 'overlay', dflt: 70, lim: [0, 100], step: 1, unit: '%', help: 'How strongly the colour covers it' },
  overlayColor: { label: 'Colour', type: 'color', fx: 'overlay', dflt: '#ff6a3d', help: 'The colour at the start of the gradient' },
  overlayColor2: { label: 'Colour 2', type: 'color', fx: 'overlay', dflt: '#7a3dff', help: 'The colour at the end of the gradient: make it the same as Colour for one flat tint' },
  overlayAngle: { label: 'Angle', type: 'num', fx: 'overlay', dflt: 90, lim: [-360, 360], step: 1, unit: '°', help: 'Which way the gradient runs: 0 is bottom to top, 90 left to right' },
  overlayShade: { label: 'Keep shading', type: 'num', fx: 'overlay', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: '100 keeps its lights and darks under the colour (a tint); 0 fills it flat' },
  reflect: { label: 'Strength', type: 'num', fx: 'reflect', dflt: 40, lim: [0, 100], step: 1, unit: '%', help: 'How clear the mirror image is. It hangs under the layer, so give it room: art or a puppet standing above the bottom of the stage' },
  reflectLen: { label: 'Length', type: 'num', fx: 'reflect', dflt: 45, lim: [5, 100], step: 1, unit: '%', help: 'How much of it the reflection shows before it fades away, as a percent of its height' },
  reflectGap: { label: 'Gap', type: 'num', fx: 'reflect', dflt: 0, lim: [-400, 400], step: 1, unit: 'px', help: 'Space between it and its reflection (negative pulls the reflection up)' + PXH },
  long: { label: 'Length', type: 'num', fx: 'long', dflt: 60, lim: [0, 400], step: 1, unit: 'px', help: 'How far the solid shadow reaches: a flat-design long shadow, or a figure\'s shadow stretched by a low sun' + PXH },
  longAngle: { label: 'Falls towards', type: 'num', fx: 'long', dflt: 135, lim: [-360, 360], step: 1, unit: '°', help: 'Which way the shadow falls: 0 is up, 90 right, 180 down, 270 left' },
  longColor: { label: 'Colour', type: 'color', fx: 'long', dflt: '#000000', help: 'The shadow\'s colour' },
  longAlpha: { label: 'Strength', type: 'num', fx: 'long', dflt: 35, lim: [0, 100], step: 1, unit: '%', help: 'How dark the shadow is' },
  echo: { label: 'Copies', type: 'num', fx: 'echo', dflt: 4, lim: [1, 10], step: 1, unit: '', help: 'How many ghost copies trail behind it' },
  echoGap: { label: 'Spacing', type: 'num', fx: 'echo', dflt: 18, lim: [0, 200], step: 1, unit: 'px', help: 'How far apart the copies are: animate it up as it moves fast, back to 0 as it stops' + PXH },
  echoAngle: { label: 'Trails towards', type: 'num', fx: 'echo', dflt: 270, lim: [-360, 360], step: 1, unit: '°', help: 'Which way the trail goes: behind where it is heading (0 is up, 90 right, 180 down, 270 left)' },
  echoFade: { label: 'Fade', type: 'num', fx: 'echo', dflt: 50, lim: [0, 95], step: 1, unit: '%', help: 'How much fainter each copy is than the one in front' },
  jitter: { label: 'Amount', type: 'num', fx: 'jitter', dflt: 3, lim: [0, 60], step: 0.5, unit: 'px', help: 'How far it shivers: cold, scared, angry, or a buzzing machine' + PXH },
  jitterRate: { label: 'Rate', type: 'num', fx: 'jitter', dflt: 14, lim: [1, 30], step: 1, unit: 'fps', help: 'How many times a second it jumps' },
  sketch: { label: 'Amount', type: 'num', fx: 'sketch', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is turned into an ink drawing on paper' },
  sketchLine: { label: 'Lines', type: 'num', fx: 'sketch', dflt: 60, lim: [0, 100], step: 1, unit: '%', help: 'How strongly the edges are inked' },
  sketchInk: { label: 'Ink', type: 'color', fx: 'sketch', dflt: '#2a2620', help: 'The colour of the lines' },
};
/** Does a look property belong to this kind of art? (on: a kind, or a list of kinds) */
export const onType = (d, type) => (Array.isArray(d.on) ? d.on.includes(type) : d.on === type);

// ---- Blend modes ----
export const BLENDS = [['', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Colour dodge'], ['color-burn', 'Colour burn'], ['soft-light', 'Soft light'], ['difference', 'Difference'], ['luminosity', 'Luminosity']];

// ---- Layer transitions (item.trans = { in, out }) and their usual lengths in seconds ----
export const TRANSITIONS = [['fade', 'Fade'], ['smoke', 'Puff of smoke'], ['beam', 'Transporter beam'], ['pop', 'Pop'], ['blur', 'Blur'], ['wipe', 'Wipe'],
  ['rise', 'Rise'], ['zoom', 'Zoom'], ['fly-left', 'Fly (left)'], ['fly-right', 'Fly (right)'], ['fly-top', 'Fly (top)'], ['fly-bottom', 'Fly (bottom)'],
  ['drop', 'Drop and bounce'], ['spin', 'Spin'], ['flip', 'Flip'], ['boing', 'Boing'], ['wipe-up', 'Wipe up'], ['wipe-down', 'Wipe down'], ['iris', 'Iris'],
  ['sparkle', 'Magic sparkles'], ['glitch', 'Glitch'], ['dissolve', 'Dissolve'], ['melt', 'Melt'], ['pixels', 'Pixel burst'],
  ['slam', 'Slam'], ['zip-left', 'Zip (left)'], ['zip-right', 'Zip (right)'], ['neon', 'Neon flicker'], ['swirl', 'Swirl'], ['burn', 'Burn'], ['ink', 'Ink blot'], ['shatter', 'Shatter']];
export const TRANS_DUR = { fade: 0.6, smoke: 0.9, beam: 1.6, pop: 0.5, blur: 0.8, wipe: 0.8, rise: 0.7, zoom: 0.6, 'fly-left': 0.8, 'fly-right': 0.8, 'fly-top': 0.8, 'fly-bottom': 0.8,
  drop: 1.1, spin: 0.9, flip: 0.7, boing: 0.9, 'wipe-up': 0.8, 'wipe-down': 0.8, iris: 0.8, sparkle: 1.2, glitch: 0.7, dissolve: 1.4, melt: 1.6, pixels: 1,
  slam: 0.7, 'zip-left': 0.6, 'zip-right': 0.6, neon: 1.2, swirl: 1, burn: 1.6, ink: 1.2, shatter: 1.1 };

// ---- Scene transitions (sc.transition = { type, dur, dir }) ----
export const SCENE_TRANS = [['none', 'None'], ['fade', 'Fade'], ['black', 'Fade through black'], ['push', 'Push'], ['wipe', 'Wipe'], ['split', 'Split'], ['reveal', 'Reveal'], ['cover', 'Cover'], ['shape', 'Shape'], ['bars', 'Random bars'], ['zoom', 'Zoom'],
  ['clock', 'Clock wipe'], ['page', 'Page turn'], ['whip', 'Whip pan'], ['glitch', 'Glitch cut'], ['ink', 'Ink spread']];
export const SCENE_TRANS_DUR = { fade: 0.7, black: 1, push: 0.8, wipe: 1, split: 1, reveal: 1, cover: 0.8, shape: 1.2, bars: 1, zoom: 0.8, clock: 1.2, page: 1.1, whip: 0.5, glitch: 0.8, ink: 1.4 };
export const SCENE_DIRS = [['right', 'From the right'], ['left', 'From the left'], ['bottom', 'From the bottom'], ['top', 'From the top']];

// ---- Stage events (sc.events), and the [action] names that fire them ----
export const STAGE_EVENTS = {
  shake: { label: 'Camera shake', icon: '〰', dur: 0.8, help: 'The stage shakes and settles: an impact, a stomp, an earthquake', props: {
    strength: { label: 'Strength', dflt: 18, lim: [1, 120], unit: 'px', help: 'How far it shakes (px on a 1000 px wide stage)' },
    speed: { label: 'Speed', dflt: 16, lim: [2, 40], unit: 'Hz', help: 'How fast it shakes: low rolls, high rattles' } } },
  lightning: { label: 'Lightning', icon: '⚡', dur: 1, help: 'A bolt of lightning and a flickering flash of light, with a roll of thunder', props: {
    x: { label: 'Bolt X', dflt: 68, lim: [0, 100], unit: '%', help: 'Where the bolt strikes, across the stage' },
    strength: { label: 'Strength', dflt: 80, lim: [0, 100], unit: '%', help: 'How bright the flash is' },
    color: { label: 'Colour', type: 'color', dflt: '#dfe8ff', help: 'The colour of the light' } } },
  flash: { label: 'Flash', icon: '✷', dur: 0.5, help: 'The stage flashes a colour and fades back: a camera, a blast, a spell, a hit', props: {
    strength: { label: 'Strength', dflt: 85, lim: [0, 100], unit: '%', help: 'How strong the flash is' },
    color: { label: 'Colour', type: 'color', dflt: '#ffffff', help: 'The colour it flashes: white, red for a hit, gold for magic' } } },
  zoomPunch: { label: 'Zoom punch', icon: '⤢', dur: 0.6, help: 'The camera punches in fast and eases back: a punchline, a shock, a reveal', props: {
    amount: { label: 'Amount', dflt: 18, lim: [2, 100], unit: '%', help: 'How far it zooms in' },
    x: { label: 'Towards X', dflt: 50, lim: [0, 100], unit: '%', help: 'Where it zooms towards, across the stage' },
    y: { label: 'Towards Y', dflt: 45, lim: [0, 100], unit: '%', help: 'Where it zooms towards, down the stage' } } },
};
/** The [action] names that fire a stage event (lower case) → its type. */
export const EVENT_TAGS = { shake: 'shake', lightning: 'lightning', flash: 'flash', zoompunch: 'zoomPunch', punch: 'zoomPunch' };

// ---- Built-in fonts and shapes (art the editor draws itself) ----
export const FONTS = [['sans', 'Sans', 'system-ui, -apple-system, "Segoe UI", sans-serif'], ['rounded', 'Rounded', '"Arial Rounded MT Bold", "Nunito", system-ui, sans-serif'],
  ['serif', 'Serif', 'Georgia, "Times New Roman", serif'], ['hand', 'Handwritten', '"Chalkboard SE", "Comic Sans MS", "Marker Felt", cursive'],
  ['typewriter', 'Typewriter', '"American Typewriter", "Courier New", monospace'], ['poster', 'Poster', 'Impact, "Arial Black", sans-serif']];
export const SHAPES = [['rect', 'Rectangle', 0.6], ['round', 'Rounded rectangle', 0.6], ['ellipse', 'Ellipse', 0.65], ['triangle', 'Triangle', 0.87], ['star', 'Star', 0.95],
  ['heart', 'Heart', 0.9], ['arrow', 'Arrow', 0.5], ['bubble', 'Speech bubble', 0.7]];

// ---- Stage looks (scene.stageFx): effects over the whole stage ----
export const SPROPS = {
  filmGrain: { g: 'film', label: 'Grain', dflt: 45, lim: [0, 100], help: 'Flickering film grain' },
  filmVignette: { g: 'film', label: 'Vignette', dflt: 55, lim: [0, 100], help: 'How dark the corners go' },
  filmFlicker: { g: 'film', label: 'Flicker', dflt: 30, lim: [0, 100], help: 'An old projector\'s unsteady light' },
  filmTone: { g: 'film', label: 'Old tint', dflt: 25, lim: [0, 100], help: 'A warm, faded old-film colour' },
  tvLines: { g: 'tv', label: 'Scanlines', dflt: 50, lim: [0, 100], help: 'The dark lines across an old screen' },
  tvCurve: { g: 'tv', label: 'Rounded screen', dflt: 50, lim: [0, 100], help: 'Rounded corners and a darker edge, like a curved glass tube' },
  tvRoll: { g: 'tv', label: 'Rolling bar', dflt: 40, lim: [0, 100], help: 'A faint bright band rolling down the screen' },
  tvGlow: { g: 'tv', label: 'Glow', dflt: 30, lim: [0, 100], help: 'Punchier, glowing colours' },
  rays: { g: 'rays', label: 'Strength', dflt: 55, lim: [0, 100], help: 'How bright the rays are' },
  raysX: { g: 'rays', label: 'From X', dflt: 18, lim: [-50, 150], help: 'Where the light comes from, across the stage (it can be off the edge)' },
  raysY: { g: 'rays', label: 'From Y', dflt: -10, lim: [-50, 150], help: 'Where the light comes from, down the stage (negative is above it)' },
  raysCount: { g: 'rays', label: 'Rays', dflt: 14, lim: [3, 40], unit: '', help: 'How many rays there are' },
  raysSway: { g: 'rays', label: 'Sway', dflt: 40, lim: [0, 100], help: 'How much the rays slowly swing' },
  raysColor: { g: 'rays', label: 'Colour', type: 'color', dflt: '#fff2c8', help: 'The colour of the light' },
  rain: { g: 'rain', label: 'Amount', dflt: 55, lim: [0, 100], help: 'How hard it rains: a drizzle to a downpour' },
  rainWind: { g: 'rain', label: 'Wind', dflt: 12, lim: [-60, 60], unit: '°', help: 'How slanted the rain falls: negative blows it to the left' },
  rainSpeed: { g: 'rain', label: 'Speed', dflt: 60, lim: [10, 100], help: 'How fast the drops fall' },
  rainColor: { g: 'rain', label: 'Colour', type: 'color', dflt: '#b4cde8', help: 'The colour of the drops' },
  snow: { g: 'snow', label: 'Amount', dflt: 50, lim: [0, 100], help: 'How thick the snow is: a few flakes to a blizzard' },
  snowSize: { g: 'snow', label: 'Flake size', dflt: 40, lim: [5, 100], help: 'How big the flakes are' },
  snowWind: { g: 'snow', label: 'Wind', dflt: 15, lim: [-100, 100], help: 'How much the flakes blow sideways: negative to the left' },
  snowColor: { g: 'snow', label: 'Colour', type: 'color', dflt: '#ffffff', help: 'The colour of the flakes' },
  leaves: { g: 'leaves', label: 'Amount', dflt: 35, lim: [0, 100], help: 'How many leaves are falling' },
  leavesSize: { g: 'leaves', label: 'Size', dflt: 50, lim: [5, 100], help: 'How big the leaves are' },
  leavesWind: { g: 'leaves', label: 'Wind', dflt: 30, lim: [-100, 100], help: 'How much they blow sideways: negative to the left' },
  leavesColor: { g: 'leaves', label: 'Colour', type: 'color', dflt: '#d9792b', help: 'Their colour (each leaf is a little different): orange for autumn, pink for blossom, green for spring' },
  confetti: { g: 'confetti', label: 'Amount', dflt: 55, lim: [0, 100], help: 'How much confetti is falling' },
  confettiSize: { g: 'confetti', label: 'Size', dflt: 45, lim: [5, 100], help: 'How big the pieces are' },
  confettiSpeed: { g: 'confetti', label: 'Speed', dflt: 50, lim: [5, 100], help: 'How fast it falls' },
  fog: { g: 'fog', label: 'Density', dflt: 55, lim: [0, 100], help: 'How thick the fog is' },
  fogHeight: { g: 'fog', label: 'Height', dflt: 55, lim: [10, 100], help: 'How high it rises: low for mist on the ground, 100 to fill the stage' },
  fogSpeed: { g: 'fog', label: 'Drift', dflt: 35, lim: [0, 100], help: 'How fast it drifts across' },
  fogColor: { g: 'fog', label: 'Colour', type: 'color', dflt: '#e6ebf0', help: 'The fog\'s colour: white, grey, or green for a swamp' },
  water: { g: 'water', label: 'Tint', dflt: 60, lim: [0, 100], help: 'How deep under the water it looks' },
  waterLight: { g: 'water', label: 'Light patterns', dflt: 55, lim: [0, 100], help: 'The rippling light from the surface (caustics)' },
  waterBubbles: { g: 'water', label: 'Bubbles', dflt: 35, lim: [0, 100], help: 'How many bubbles rise' },
  waterColor: { g: 'water', label: 'Colour', type: 'color', dflt: '#1d8fb0', help: 'The water\'s colour' },
  todHour: { g: 'tod', label: 'Hour', dflt: 19, lim: [0, 24], step: 0.25, unit: 'h', help: 'The time of day the light says: about 6 is dawn, 12 noon (no change), 18.5 sunset, 22 to 4 night' },
  todAmount: { g: 'tod', label: 'Strength', dflt: 80, lim: [0, 100], help: 'How strongly the light is changed' },
  letterbox: { g: 'letterbox', label: 'Bars', dflt: 12, lim: [0, 40], help: 'How tall each bar is, as a percent of the stage\'s height: 12 is a wide cinema screen' },
  letterboxColor: { g: 'letterbox', label: 'Colour', type: 'color', dflt: '#000000', help: 'The bars\' colour' },
  bokeh: { g: 'bokeh', label: 'Amount', dflt: 45, lim: [0, 100], help: 'How many out-of-focus lights float in front' },
  bokehSize: { g: 'bokeh', label: 'Size', dflt: 50, lim: [5, 100], help: 'How big the circles of light are' },
  bokehDrift: { g: 'bokeh', label: 'Drift', dflt: 30, lim: [0, 100], help: 'How fast they float about' },
  bokehColor: { g: 'bokeh', label: 'Colour', type: 'color', dflt: '#ffd9a0', help: 'The colour of the lights: warm for fairy lights, cool for a city at night' },
  flare: { g: 'flare', label: 'Strength', dflt: 60, lim: [0, 100], help: 'How bright the flare is' },
  flareX: { g: 'flare', label: 'From X', dflt: 80, lim: [-50, 150], help: 'Where the light is, across the stage' },
  flareY: { g: 'flare', label: 'From Y', dflt: 16, lim: [-50, 150], help: 'Where the light is, down the stage' },
  flareColor: { g: 'flare', label: 'Colour', type: 'color', dflt: '#ffdca0', help: 'The colour of the light' },
  dream: { g: 'dream', label: 'Soft focus', dflt: 55, lim: [0, 100], help: 'How soft and glowing the picture is' },
  dreamEdge: { g: 'dream', label: 'Hazy edge', dflt: 60, lim: [0, 100], help: 'How far a hazy glow comes in from the edges' },
  dreamColor: { g: 'dream', label: 'Colour', type: 'color', dflt: '#fff0f8', help: 'The colour of the haze' },
};

/** The scene transitions that come in from a side (sc.transition.dir). */
export const DIR_TRANSITIONS = ['push', 'wipe', 'reveal', 'cover', 'whip'];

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
  fill2: { label: 'Fill to', type: 'color', field: 'fill2', dflt: '#ffd76a', on: ['shape', 'path'], grad: 'fill', help: 'A gradient fill runs from the Fill colour to this one' },
  fillAngle: { label: 'Fill angle', type: 'num', field: 'fillAngle', dflt: 90, lim: [-3600, 3600], step: 1, unit: '°', on: ['shape', 'path'], grad: 'fill', linear: true, help: 'Which way a linear gradient fill runs: 0 is left to right, 90 top to bottom. Animate it to turn the gradient' },
  stroke: { label: 'Line', type: 'color', field: 'stroke', dflt: '#1d1a17', on: ['shape', 'path'], optional: true, help: 'The colour of the line' },
  stroke2: { label: 'Line to', type: 'color', field: 'stroke2', dflt: '#ffd76a', on: ['shape', 'path'], grad: 'stroke', help: 'A gradient line runs from the Line colour to this one' },
  strokeAngle: { label: 'Line angle', type: 'num', field: 'strokeAngle', dflt: 0, lim: [-3600, 3600], step: 1, unit: '°', on: ['shape', 'path'], grad: 'stroke', linear: true, help: 'Which way a linear gradient line runs: 0 is left to right, 90 top to bottom. Animate it to turn the gradient' },
  strokeW: { label: 'Line width', type: 'num', field: 'strokeW', dflt: 2, lim: [0, 20], step: 0.5, unit: '', on: 'shape', help: 'How thick the line is, in hundredths of the shape\'s width' },
  points: { label: 'Points', type: 'num', field: 'points', dflt: 5, lim: [3, 100], step: 1, unit: '', on: 'shape', star: true, help: 'How many points the star has. While drawing with the Star tool, the up and down arrows add and take away points' },
  inner: { label: 'Inner radius', type: 'num', field: 'inner', dflt: 40, lim: [1, 100], step: 1, unit: '%', on: 'shape', star: true, help: 'How far in the star\'s points go between its tips, as a percent of how far out the tips are: low is spiky, 100 a polygon. Animate it to make the star pulse' },
  sides: { label: 'Sides', type: 'num', field: 'sides', dflt: 6, lim: [3, 100], step: 1, unit: '', on: 'shape', poly: true, help: 'How many sides the polygon has. While drawing with the Polygon tool, the up and down arrows add and take away sides' },
  corner: { label: 'Corner radius', type: 'num', field: 'corner', dflt: 0, lim: [0, 50], step: 0.5, unit: '', on: 'shape', rect: true, help: 'How rounded a rectangle\'s corners are, in hundredths of its width (as the line width). On the stage, drag the dot inside its top-left corner. Resizing it with the handles keeps the corners as they are' },
  pts: { label: 'Path', type: 'pts', field: 'pts', dflt: [], on: ['path', 'vector'], help: 'The line\'s points. Start the stopwatch, move the playhead, then edit the points (double-click the line) and a keyframe of the whole shape is set there: the points move from one shape to the next' },
  lineW: { label: 'Line width', type: 'num', field: 'strokeW', dflt: 6, lim: [0, 200], step: 0.5, unit: 'px', on: 'path', help: 'How thick the line is' + ' (px on a 1000 px wide stage; scaling the drawing doesn\'t change it)' },
  trimStart: { label: 'Trim start', type: 'num', field: 'trimStart', dflt: 0, lim: [0, 100], step: 0.5, unit: '%', on: ['path', 'vector'], help: 'Where the visible part of the line begins, as a percent of its length. Keyframe it (with Trim end) to make the line draw on or wipe away' },
  trimEnd: { label: 'Trim end', type: 'num', field: 'trimEnd', dflt: 100, lim: [0, 100], step: 0.5, unit: '%', on: ['path', 'vector'], help: 'Where the visible part of the line ends, as a percent of its length. Keyframe it from 0 to 100 to draw the line on' },
  trimOffset: { label: 'Trim offset', type: 'num', field: 'trimOffset', dflt: 0, lim: [-10000, 10000], step: 1, unit: '%', on: ['path', 'vector'], help: 'Slides the visible part along the line (100 is once along it; it wraps round). Animate it to send a dash travelling along the path' },
  dashOffset: { label: 'Dash offset', type: 'num', field: 'dashOffset', dflt: 0, lim: [-100000, 100000], step: 0.5, unit: '', on: ['path', 'vector'], help: 'Slides the dashes along the line, in line widths. Animate it for marching ants' },
  color: { label: 'Colour', type: 'color', field: 'color', dflt: '#ffffff', on: 'text', help: 'The colour of the letters' },
  size: { label: 'Size', type: 'num', field: 'size', dflt: 12, lim: [1, 80], step: 0.5, unit: '', on: 'text', help: 'How tall the letters are, as a percent of the box\'s width (Scale makes the whole box bigger or smaller)' },
  outline: { label: 'Outline', type: 'color', field: 'outline', dflt: '#1d1a17', on: 'text', optional: true, help: 'A border round the letters, so they read on any picture' },
  outlineW: { label: 'Outline size', type: 'num', field: 'outlineW', dflt: 5, lim: [0, 20], step: 0.5, unit: '%', on: 'text', outline: true, help: 'How thick the outline is, as a percent of the letters\' size' },
  bg: { label: 'Box', type: 'color', field: 'bg', dflt: '#ffffff', on: 'text', optional: true, help: 'A coloured box behind the words' },
  spacing: { label: 'Spacing', type: 'num', field: 'spacing', dflt: 0, lim: [-20, 150], step: 1, unit: '%', on: 'text', help: 'Room between the letters, as a percent of their size. Animate it to spread a title out' },
  value: { label: 'Value', type: 'num', field: 'value', dflt: 0, lim: [-1000000, 1000000], step: 1, unit: '', on: 'chart', gauge: true, help: 'What the gauge reads. Keyframe it and the needle follows, swinging past each new value and settling, as it does when it comes on. Keys with Hold make it jump' },
  grow: { label: 'Grow', type: 'num', field: 'grow', dflt: 100, lim: [0, 100], step: 1, unit: '%', on: 'chart', help: 'How much of the chart is there: bars rise, a line draws itself, a pie sweeps round, a gauge\'s needle rises from its lower end. Keyframe it from 0 to 100 to time it yourself (it then takes the place of Grow in)' },
  round: { label: 'Roundness', type: 'num', field: 'round', dflt: 0, lim: [0, 100], step: 1, unit: '%', on: 'chart', gauge: false, help: 'How rounded the ends of the bars are, and in 3D their upright edges (bar and stacked bar charts), or the rims of a 3D pie or doughnut: 0 is square, 100 is fully round' },
  depth: { label: 'Depth', type: 'num', field: 'depth', dflt: 100, lim: [0, 400], step: 5, unit: '%', on: 'chart', gauge: false, d3: true, help: 'How deep the 3D chart is: 100 is the usual depth, 0 flat, 200 twice as deep. Only for 3D charts' },
  callPoint: { label: 'Call out', type: 'num', field: 'callPoint', dflt: 0, lim: [0, 40], step: 1, unit: '', on: 'chart', gauge: false, help: 'The data point to call out: 1 is the first label, 2 the second… 0 none. Keyframe it to go from one to another (make the keys Hold to jump)' },
  callAmount: { label: 'Call-out amount', type: 'num', field: 'callAmount', dflt: 100, lim: [0, 100], step: 5, unit: '%', on: 'chart', gauge: false, call: true, help: 'How far called out the data point is. Keyframe it from 0 to 100, just after a click stop, to call it out on a click' },
  callPull: { label: 'Pull out', type: 'num', field: 'callPull', dflt: 50, lim: [0, 100], step: 5, unit: '%', on: 'chart', gauge: false, call: true, pie: true, help: 'How far its slice pulls out of the pie or doughnut' },
  callSize: { label: 'Enlarge', type: 'num', field: 'callSize', dflt: 50, lim: [0, 100], step: 5, unit: '%', on: 'chart', gauge: false, call: true, help: 'How much it grows: a slice reaches further out (and stands taller in 3D), a bar gets wider, a point bigger, and its number with it' },
  callDim: { label: 'Fade the others', type: 'num', field: 'callDim', dflt: 50, lim: [0, 100], step: 5, unit: '%', on: 'chart', gauge: false, call: true, help: 'How far the other data points fade back to grey' },
  cardBg: { label: 'Background', type: 'color', field: 'bg', dflt: '#ffffff', on: 'chart', optional: true, help: 'The card behind the chart. Untick for none: the chart sits straight on the stage' },
  cardAlpha: { label: 'Background opacity', type: 'num', field: 'bgAlpha', dflt: 100, lim: [0, 100], step: 1, unit: '%', on: 'chart', help: 'How solid the background is: 100 is solid, less lets the stage show through' },
  cardBorder: { label: 'Border', type: 'color', field: 'border', dflt: '#1d1a17', on: 'chart', optional: true, help: 'A line round the card. Untick for none' },
  cardBorderW: { label: 'Border width', type: 'num', field: 'borderW', dflt: 1, lim: [0, 20], step: 0.5, unit: '', on: 'chart', help: 'How thick the border is, in hundredths of the chart\'s width' },
  reveal: { label: 'Reveal', type: 'num', field: 'reveal', dflt: 100, lim: [0, 100], step: 1, unit: '%', on: 'text', help: 'How much of the text shows, letter by letter. Keyframe it from 0 to 100 to type it out' },
  scaleY: { label: 'Scale Y', sub: 'Y', type: 'num', field: 'scaleY', dflt: 100, lim: [-300, 300], step: 1, unit: '%', dim: true, help: 'How tall it is, apart from its width (Scale X): a percentage, like Scale. Negative flips it upside down. 🔗 on Scale links the two again' },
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
  glitchfx: { label: 'Strength', type: 'num', fx: 'glitchfx', dflt: 14, lim: [0, 120], step: 1, unit: 'px', help: 'How far the bands of the picture jump sideways when it glitches' + PXH },
  glitchRate: { label: 'How often', type: 'num', fx: 'glitchfx', dflt: 30, lim: [0, 100], step: 1, unit: '%', help: 'How much of the time it is glitching: a little for a faulty screen, 100 for a picture breaking up. Keyframe it up for a moment of trouble' },
  neon: { label: 'Tube width', type: 'num', fx: 'neon', dflt: 3, lim: [0.5, 30], step: 0.5, unit: 'px', help: 'How thick the bright tube round its edge is' + PXH },
  neonGlow: { label: 'Glow', type: 'num', fx: 'neon', dflt: 16, lim: [0, 120], step: 1, unit: 'px', help: 'How far the coloured light spreads from the tube' + PXH },
  neonColor: { label: 'Colour', type: 'color', fx: 'neon', dflt: '#ff3df0', help: 'The colour of the light' },
  neonFill: { label: 'Inside', type: 'num', fx: 'neon', dflt: 20, lim: [0, 100], step: 1, unit: '%', help: 'How much of the picture inside the tube still shows: 0 is just the glowing outline in the dark' },
  neonFlicker: { label: 'Flicker', type: 'num', fx: 'neon', dflt: 15, lim: [0, 100], step: 1, unit: '%', help: 'How unsteady the light is: 0 is steady, more is a sign on the blink' },
  wcolor: { label: 'Amount', type: 'num', fx: 'wcolor', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is turned into a watercolour painting' },
  wcolorBleed: { label: 'Bleed', type: 'num', fx: 'wcolor', dflt: 8, lim: [1, 60], step: 0.5, unit: 'px', help: 'How far the paint runs past its lines' + PXH },
  wcolorEdge: { label: 'Wet edges', type: 'num', fx: 'wcolor', dflt: 60, lim: [0, 100], step: 1, unit: '%', help: 'How much the paint pools darker where each colour ends, as it does when it dries' },
  wave: { label: 'Height', type: 'num', fx: 'wave', dflt: 16, lim: [0, 120], step: 0.5, unit: 'px', help: 'How far it waves up and down: a flag, a banner, a reflection in water' + PXH },
  waveLen: { label: 'Wavelength', type: 'num', fx: 'wave', dflt: 180, lim: [20, 1200], step: 1, unit: 'px', help: 'How long each wave is, from crest to crest' + PXH },
  waveSpeed: { label: 'Speed', type: 'num', fx: 'wave', dflt: 1, lim: [0, 6], step: 0.1, unit: '×', help: 'How fast the waves run along it: 0 holds them still' },
  waveAngle: { label: 'Runs', type: 'num', fx: 'wave', dflt: 90, lim: [-360, 360], step: 1, unit: '°', help: 'Which way the waves travel: 90 is to the right (a flag on a pole at its left), 270 to the left, 0 up (it waves side to side)' },
  chalk: { label: 'Amount', type: 'num', fx: 'chalk', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it looks drawn in chalk or crayon' },
  chalkGrain: { label: 'Grain', type: 'num', fx: 'chalk', dflt: 3, lim: [0.5, 30], step: 0.5, unit: 'px', help: 'How coarse the gaps in the strokes are: small is fine chalk, larger is a waxy crayon on rough paper' + PXH },
  chalkAngle: { label: 'Strokes', type: 'num', fx: 'chalk', dflt: 30, lim: [-360, 360], step: 1, unit: '°', help: 'Which way the strokes run: 0 is up and down, 90 across' },
  shine: { label: 'Strength', type: 'num', fx: 'shine', dflt: 80, lim: [0, 100], step: 1, unit: '%', help: 'How bright the glint is: a polished logo, a sword, a new car, a gold coin' },
  shineWidth: { label: 'Width', type: 'num', fx: 'shine', dflt: 18, lim: [2, 80], step: 1, unit: '%', help: 'How wide the band of light is, as a percent of its width' },
  shineEvery: { label: 'Every', type: 'num', fx: 'shine', dflt: 3, lim: [0.4, 30], step: 0.1, unit: 's', help: 'How often the glint sweeps across (it takes 0.8 s, or less when this is shorter)' },
  shineAngle: { label: 'Slant', type: 'num', fx: 'shine', dflt: 25, lim: [-60, 60], step: 1, unit: '°', help: 'How far the band leans from upright' },
  shineColor: { label: 'Colour', type: 'color', fx: 'shine', dflt: '#ffffff', help: 'The colour of the glint' },
  thermal: { label: 'Amount', type: 'num', fx: 'thermal', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is turned into a heat camera\'s picture: dark parts cold blue, light parts hot yellow and white' },
  thermalHeat: { label: 'Heat', type: 'num', fx: 'thermal', dflt: 0, lim: [-60, 60], step: 1, unit: '%', help: 'Warmer or colder all over: keyframe it up as something heats up' },
  frost: { label: 'Blur', type: 'num', fx: 'frost', dflt: 6, lim: [0, 60], step: 0.5, unit: 'px', help: 'How blurred it is behind the glass' + PXH },
  frostGrain: { label: 'Grain', type: 'num', fx: 'frost', dflt: 4, lim: [0, 30], step: 0.5, unit: 'px', help: 'How far the frost scatters it: 0 is smooth glass' + PXH },
  frostTint: { label: 'Frost', type: 'num', fx: 'frost', dflt: 30, lim: [0, 100], step: 1, unit: '%', help: 'How pale and milky the glass is' },
  frostColor: { label: 'Colour', type: 'color', fx: 'frost', dflt: '#eaf4ff', help: 'The colour of the frost: white, icy blue' },
  rglass: { label: 'Bend', type: 'num', fx: 'rglass', dflt: 10, lim: [0, 120], step: 0.5, unit: 'px', help: 'How far each rib of the glass bends what is behind it' + PXH },
  rglassSize: { label: 'Rib width', type: 'num', fx: 'rglass', dflt: 18, lim: [3, 300], step: 0.5, unit: 'px', help: 'How wide each rib of the glass is: narrow for reeded glass, wide for big wavy panes' + PXH },
  rglassWobble: { label: 'Ripple', type: 'num', fx: 'rglass', dflt: 10, lim: [0, 120], step: 0.5, unit: 'px', help: 'How wavy the ribs are: 0 is straight reeded glass, more is old, rippled glass' + PXH },
  rglassAngle: { label: 'Slant', type: 'num', fx: 'rglass', dflt: 0, lim: [-360, 360], step: 1, unit: '°', help: 'Which way the ribs run: 0 is upright, 90 across' },
  rglassShine: { label: 'Shine', type: 'num', fx: 'rglass', dflt: 30, lim: [0, 100], step: 1, unit: '%', help: 'How brightly the edge of each rib catches the light' },
  lglass: { label: 'Bend', type: 'num', fx: 'lglass', dflt: 14, lim: [0, 120], step: 0.5, unit: 'px', help: 'How strongly its rounded edges bend the picture, like a thick lens' + PXH },
  lglassEdge: { label: 'Edge', type: 'num', fx: 'lglass', dflt: 18, lim: [2, 200], step: 0.5, unit: 'px', help: 'How wide its rounded glass edge is' + PXH },
  lglassShine: { label: 'Shine', type: 'num', fx: 'lglass', dflt: 70, lim: [0, 100], step: 1, unit: '%', help: 'How bright the light caught on its edges is' },
  lglassClear: { label: 'See-through', type: 'num', fx: 'lglass', dflt: 20, lim: [0, 100], step: 1, unit: '%', help: 'How much of the stage behind shows through its middle: 0 is solid, 100 only its shining edges are left' },
  gblock: { label: 'Bend', type: 'num', fx: 'gblock', dflt: 14, lim: [0, 120], step: 0.5, unit: 'px', help: 'How strongly each block bends what is behind it' + PXH },
  gblockSize: { label: 'Block size', type: 'num', fx: 'gblock', dflt: 48, lim: [6, 400], step: 1, unit: 'px', help: 'How big each glass block is' + PXH },
  gblockLines: { label: 'Joins', type: 'num', fx: 'gblock', dflt: 50, lim: [0, 100], step: 1, unit: '%', help: 'How strongly the joins between the blocks and their shine show' },
  stained: { label: 'Amount', type: 'num', fx: 'stained', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is turned into a stained-glass window' },
  stainedSize: { label: 'Pieces', type: 'num', fx: 'stained', dflt: 70, lim: [10, 600], step: 1, unit: 'px', help: 'How big the pieces of glass are' + PXH },
  stainedLead: { label: 'Lead width', type: 'num', fx: 'stained', dflt: 2.5, lim: [0, 20], step: 0.5, unit: 'px', help: 'How thick the lead lines between the pieces are: 0 for none' + PXH },
  stainedColor: { label: 'Lead', type: 'color', fx: 'stained', dflt: '#1c1a18', help: 'The colour of the lead lines' },
  engrave: { label: 'Amount', type: 'num', fx: 'engrave', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is turned into an engraving: shaded with fine lines, crossed in the darkest parts, like an old banknote or book plate' },
  engraveSize: { label: 'Line spacing', type: 'num', fx: 'engrave', dflt: 3, lim: [2, 40], step: 0.5, unit: 'px', help: 'How far apart the lines are' + PXH },
  engraveInk: { label: 'Ink', type: 'color', fx: 'engrave', dflt: '#1f1a14', help: 'The colour of the lines' },
  crt: { label: 'Strength', type: 'num', fx: 'crt', dflt: 70, lim: [0, 100], step: 1, unit: '%', help: 'How strongly it looks shown on an old screen: scanlines, split colours, a glow and a flicker' },
  crtLines: { label: 'Line spacing', type: 'num', fx: 'crt', dflt: 4, lim: [1.5, 30], step: 0.5, unit: 'px', help: 'How far apart the scanlines are' + PXH },
  crtGlow: { label: 'Glow', type: 'num', fx: 'crt', dflt: 40, lim: [0, 100], step: 1, unit: '%', help: 'How much light bleeds out round it' },
  rainbow: { label: 'Strength', type: 'num', fx: 'rainbow', dflt: 60, lim: [0, 100], step: 1, unit: '%', help: 'How strongly the rainbow colours show: a shiny foil card, a unicorn, a magic potion' },
  rainbowSize: { label: 'Size', type: 'num', fx: 'rainbow', dflt: 80, lim: [10, 300], step: 1, unit: '%', help: 'How wide one rainbow is, as a percent of its width' },
  rainbowSpeed: { label: 'Speed', type: 'num', fx: 'rainbow', dflt: 1, lim: [0, 6], step: 0.1, unit: '×', help: 'How fast the colours run across it: 0 holds them still' },
  rainbowAngle: { label: 'Slant', type: 'num', fx: 'rainbow', dflt: 30, lim: [-60, 60], step: 1, unit: '°', help: 'How far the bands of colour lean from upright' },
  blueprint: { label: 'Amount', type: 'num', fx: 'blueprint', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is turned into a blueprint: pale lines on blue paper, an inventor\'s plan, a heist' },
  blueprintGrid: { label: 'Grid', type: 'num', fx: 'blueprint', dflt: 24, lim: [0, 200], step: 1, unit: 'px', help: 'How far apart the grid lines are: 0 for none' + PXH },
  blueprintPaper: { label: 'Paper', type: 'color', fx: 'blueprint', dflt: '#1c4f96', help: 'The colour of the paper' },
  blueprintInk: { label: 'Lines', type: 'color', fx: 'blueprint', dflt: '#e8f3ff', help: 'The colour of the lines' },
  dither: { label: 'Amount', type: 'num', fx: 'dither', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is turned into two colours of dots, like an old computer or handheld game screen' },
  ditherSize: { label: 'Dot size', type: 'num', fx: 'dither', dflt: 3, lim: [1, 20], step: 0.5, unit: 'px', help: 'How big each dot is' + PXH },
  ditherDark: { label: 'Dark', type: 'color', fx: 'dither', dflt: '#0f380f', help: 'The colour of the dark dots' },
  ditherLight: { label: 'Light', type: 'color', fx: 'dither', dflt: '#9bbc0f', help: 'The colour of the light dots' },
  night: { label: 'Amount', type: 'num', fx: 'night', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is seen through night-vision goggles: all in bright green, fizzing with grain' },
  nightGain: { label: 'Brightness', type: 'num', fx: 'night', dflt: 50, lim: [0, 100], step: 1, unit: '%', help: 'How much the goggles brighten it' },
  nightGrain: { label: 'Grain', type: 'num', fx: 'night', dflt: 40, lim: [0, 100], step: 1, unit: '%', help: 'How much the picture fizzes with noise' },
  fire: { label: 'Flame height', type: 'num', fx: 'fire', dflt: 60, lim: [0, 400], step: 1, unit: 'px', help: 'How high the flames lick up off it: 0 puts them out' + PXH },
  fireSize: { label: 'Flame size', type: 'num', fx: 'fire', dflt: 22, lim: [4, 200], step: 0.5, unit: 'px', help: 'How wide each tongue of flame is: small for a candle-like flicker, big for a bonfire' + PXH },
  fireSpeed: { label: 'Speed', type: 'num', fx: 'fire', dflt: 1, lim: [0, 5], step: 0.1, unit: '×', help: 'How fast the flames rise: 0 holds them still' },
  fireColor: { label: 'Colour', type: 'color', fx: 'fire', dflt: '#ff6a10', help: 'The colour of the flames (their hearts burn paler): orange for fire, green or blue for magic fire' },
  fireOver: { label: 'Over it', type: 'num', fx: 'fire', dflt: 50, lim: [0, 100], step: 1, unit: '%', help: 'How much the flames lick over its edges as well as rising behind it' },
  electric: { label: 'Reach', type: 'num', fx: 'electric', dflt: 16, lim: [0, 200], step: 0.5, unit: 'px', help: 'How far the crackling arcs reach out round it: 0 turns it off' + PXH },
  electricSize: { label: 'Arc size', type: 'num', fx: 'electric', dflt: 26, lim: [4, 200], step: 0.5, unit: 'px', help: 'How big the twists in the arcs are' + PXH },
  electricRate: { label: 'Crackle', type: 'num', fx: 'electric', dflt: 14, lim: [0, 30], step: 1, unit: '/s', help: 'How many times a second the arcs jump to a new place: 0 holds them still' },
  electricColor: { label: 'Colour', type: 'color', fx: 'electric', dflt: '#6fd2ff', help: 'The colour of the glow round the arcs (their cores are white): blue for electricity, purple for magic, green for toxic' },
  metallic: { label: 'Amount', type: 'num', fx: 'metallic', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is turned to polished metal: a trophy, a robot, a coin, gold letters' },
  metallicColor: { label: 'Metal', type: 'color', fx: 'metallic', dflt: '#f2c14e', help: 'The colour of the metal: gold, silver or chrome (pale grey-blue), copper, bronze' },
  metallicBands: { label: 'Reflections', type: 'num', fx: 'metallic', dflt: 3, lim: [1, 8], step: 1, unit: '', help: 'How many bands of light and dark it reflects: 1 is soft brushed metal, more is mirror-like chrome' },
  metallicShine: { label: 'Shine', type: 'num', fx: 'metallic', dflt: 60, lim: [0, 100], step: 1, unit: '%', help: 'How brightly its rounded edges catch the light' },
  frozen: { label: 'Amount', type: 'num', fx: 'frozen', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is frozen solid: icy blue, cracked, with frost round its edge' },
  frozenCracks: { label: 'Cracks', type: 'num', fx: 'frozen', dflt: 50, lim: [0, 100], step: 1, unit: '%', help: 'How strongly the cracks in the ice show' },
  frozenFrost: { label: 'Frost', type: 'num', fx: 'frozen', dflt: 10, lim: [0, 100], step: 0.5, unit: 'px', help: 'How far the white frost creeps in from its edge: 0 for none' + PXH },
  frozenColor: { label: 'Ice', type: 'color', fx: 'frozen', dflt: '#9fdcff', help: 'The colour of the ice' },
  mosaic: { label: 'Tile size', type: 'num', fx: 'mosaic', dflt: 16, lim: [4, 200], step: 0.5, unit: 'px', help: 'How big each tile of the mosaic is' + PXH },
  mosaicGrout: { label: 'Grout', type: 'num', fx: 'mosaic', dflt: 2, lim: [0, 30], step: 0.5, unit: 'px', help: 'How wide the grout between the tiles is: 0 for none' + PXH },
  mosaicColor: { label: 'Grout colour', type: 'color', fx: 'mosaic', dflt: '#e8e1d2', help: 'The colour of the grout' },
  mosaicVary: { label: 'Variety', type: 'num', fx: 'mosaic', dflt: 30, lim: [0, 100], step: 1, unit: '%', help: 'How much each tile\'s shade differs from its neighbours\', like hand-cut stone or glass' },
  xray: { label: 'Amount', type: 'num', fx: 'xray', dflt: 100, lim: [0, 100], step: 1, unit: '%', help: 'How far it is seen as an X-ray: glowing pale where it is dense, see-through where it is not' },
  xrayColor: { label: 'Colour', type: 'color', fx: 'xray', dflt: '#bfeaff', help: 'The colour of the X-ray\'s glow' },
  xrayGlow: { label: 'Glow', type: 'num', fx: 'xray', dflt: 50, lim: [0, 100], step: 1, unit: '%', help: 'How much it glows on the dark film' },
  // ---- 3D (like After Effects' 3D layers, camera and lights; see editor/space3d.mjs). Distances are % of the stage's width; z grows away from you ----
  // l3: a property of every 3D layer (a 3D object, the camera, a light, or a puppet or piece of art with its 3D switch on)
  z: { label: 'Position Z', sub: 'Z', type: 'num', field: 'z', dflt: 0, lim: [-2000, 2000], step: 1, unit: '%', l3: true, help: 'How far away it is, as a percent of the stage\'s width: 0 is the stage itself, more is further away, less comes towards you' },
  scaleZ: { label: 'Scale Z', sub: 'Z', type: 'num', field: 'scaleZ', dflt: 100, lim: [1, 2000], step: 1, unit: '%', l3: true, help: 'How deep a 3D object is, as a percent of its Scale: 100 keeps it in proportion, 200 is twice as deep, 10 nearly flat' },
  rotX: { label: 'X rotation', sub: 'X', type: 'num', field: 'rotX', dflt: 0, lim: [-3600, 3600], step: 1, unit: '°', l3: true, help: 'Tips it forwards or back, about a line across it (degrees)' },
  rotY: { label: 'Y rotation', sub: 'Y', type: 'num', field: 'rotY', dflt: 0, lim: [-3600, 3600], step: 1, unit: '°', l3: true, help: 'Turns it left or right, about a line down it (degrees)' },
  objColor: { label: 'Colour', type: 'color', field: 'color', dflt: '#e8742f', on: ['prim', 'text3d'], help: 'The colour of its surface' },
  metal: { label: 'Metal', type: 'num', field: 'metal', dflt: 10, lim: [0, 100], step: 1, unit: '%', on: ['prim', 'text3d', 'model'], help: 'How metallic its surface is: 0 is paint or plastic, 100 polished metal that reflects its colour' },
  rough: { label: 'Roughness', type: 'num', field: 'rough', dflt: 45, lim: [0, 100], step: 1, unit: '%', on: ['prim', 'text3d', 'model'], help: 'How matt its surface is: 0 is glossy with sharp highlights, 100 chalky' },
  depth3: { label: 'Depth', type: 'num', field: 'depth', dflt: 30, lim: [0, 400], step: 1, unit: '%', on: 'text3d', help: 'How deep the letters are extruded, as a percent of their height' },
  bevel3: { label: 'Bevel', type: 'num', field: 'bevel', dflt: 4, lim: [0, 30], step: 0.5, unit: '%', on: 'text3d', help: 'How rounded the letters\' edges are, as a percent of their height (0: sharp edges)' },
  zoom: { label: 'Zoom', type: 'num', field: 'zoom', dflt: 138.9, lim: [10, 1000], step: 0.5, unit: '%', on: 'camera', help: 'The lens: how far from the camera a picture appears at its true size, as a percent of the stage\'s width. Less is a wide angle (more perspective), more a telephoto (flatter). 139 is a 50 mm lens' },
  tx: { label: 'Aim', type: 'num', field: 'tx', dflt: 50, lim: [-500, 600], step: 0.5, unit: '%', on: ['camera', 'light'], lights: ['spot', 'parallel'], help: 'Its point of interest, where it aims: across the stage (% of its width)' },
  ty: { label: 'Aim Y', sub: 'Y', type: 'num', field: 'ty', dflt: 50, lim: [-500, 600], step: 0.5, unit: '%', on: ['camera', 'light'], lights: ['spot', 'parallel'], help: 'Its point of interest, where it aims: down the stage (% of its height)' },
  tz: { label: 'Aim Z', sub: 'Z', type: 'num', field: 'tz', dflt: 0, lim: [-2000, 2000], step: 1, unit: '%', on: ['camera', 'light'], lights: ['spot', 'parallel'], help: 'Its point of interest, where it aims: how far away (% of the stage\'s width; 0 is the stage)' },
  intensity: { label: 'Intensity', type: 'num', field: 'intensity', dflt: 100, lim: [0, 500], step: 1, unit: '%', on: 'light', help: 'How bright the light is' },
  lightColor: { label: 'Colour', type: 'color', field: 'color', dflt: '#ffffff', on: 'light', help: 'The colour of the light' },
  cone: { label: 'Cone', type: 'num', field: 'cone', dflt: 60, lim: [1, 179], step: 1, unit: '°', on: 'light', lights: ['spot'], help: 'Cone angle: how wide the spotlight\'s beam is' },
  feather: { label: 'Feather', type: 'num', field: 'feather', dflt: 40, lim: [0, 100], step: 1, unit: '%', on: 'light', lights: ['spot'], help: 'Cone feather: how soft the edge of the beam is' },
  shadowDark: { label: 'Shadows', type: 'num', field: 'shadowDark', dflt: 60, lim: [0, 100], step: 1, unit: '%', on: 'light', lights: ['spot', 'parallel', 'point'], help: 'Shadow darkness: how dark the shadows it casts are (when Casts shadows is on)' },
};
// ---- a vector layer's shapes (a Unite shape, an imported SVG): each shape's fill, line colour and line width, keyframed one by one ----
// Keys '<fill | stroke | sw>.<n>' (n: the shape's index in p.items, from 0); the value lives on p.items[n] (d.item says which). The first VX_MAX
// shapes of a layer can be animated (the panel lists as many). Removing a shape moves the keys of the shapes after it down one.
export const VX_MAX = 60;
export const VX_PROPS = ['fill', 'stroke', 'sw'];
export const vxKey = (k, n) => `${k}.${n}`;
for (let n = 0; n < VX_MAX; n++) {
  XPROPS[vxKey('fill', n)] = { label: `Shape ${n + 1} fill`, short: 'Fill', type: 'color', field: 'fill', item: n, dflt: '#888888', on: 'vector', optional: true, help: 'The colour inside this shape. Untick for none' };
  XPROPS[vxKey('stroke', n)] = { label: `Shape ${n + 1} line`, short: 'Line', type: 'color', field: 'stroke', item: n, dflt: '#1d1a17', on: 'vector', optional: true, help: 'The colour of this shape\'s line. Untick for none' };
  XPROPS[vxKey('sw', n)] = { label: `Shape ${n + 1} line width`, short: 'Line width', type: 'num', field: 'sw', item: n, dflt: 0, lim: [0, 100], step: 0.1, unit: '%', on: 'vector', help: 'How thick this shape\'s line is, as a percent of the layer\'s width (it scales with the layer)' };
}
// ---- 3D layers: the kinds, and their choices ----
/** Kinds of art that are 3D by nature (always in the camera's space). */
export const KINDS_3D = ['prim', 'text3d', 'model', 'camera', 'light'];
export const PRIMS = [['cube', 'Cube'], ['sphere', 'Sphere'], ['cylinder', 'Cylinder'], ['cone', 'Cone'], ['torus', 'Torus'], ['pyramid', 'Pyramid'], ['plane', 'Plane (floor or wall)']];
export const LIGHT_TYPES = [['spot', 'Spot'], ['point', 'Point'], ['parallel', 'Parallel (sun)'], ['ambient', 'Ambient']];
export const FONTS_3D = [['helvetiker', 'Helvetiker (sans)'], ['optimer', 'Optimer (serif-like)']];
/** Does a property apply to this item? (its kind, and for lights the kind of light) */
/** A 3D layer's name when it has none of its own (the timeline's, and what [show …] / [hide …] call it). */
export function label3d(p) {
  if (p.type === 'prim') return PRIMS.find(([k]) => k === p.shape)?.[1].replace(/ \(.*\)$/, '') || 'Cube';
  if (p.type === 'text3d') return String(p.text || '').split('\n').map((l) => l.trim()).find(Boolean)?.slice(0, 32) || '3D text';
  if (p.type === 'camera') return 'Camera';
  if (p.type === 'light') return `${{ spot: 'Spot', point: 'Point', parallel: 'Parallel', ambient: 'Ambient' }[p.light || 'spot']} light`;
  return null;
}
export const propOn = (d, p) => onType(d, p?.type) && (d.item === undefined || d.item < (p.items?.length || 0)) && (!d.lights || d.lights.includes(p.light || 'spot')) && gradOn(d, p) && callOn(d, p);
/** A fill's or a line's gradient kind: p.fillGrad / p.strokeGrad, 'linear' or 'radial' (absent: a solid colour). */
export const GRADS = [['', 'Solid'], ['linear', 'Linear'], ['radial', 'Radial']];
export const gradOf = (p, k) => (['linear', 'radial'].includes(p?.[k + 'Grad']) ? p[k + 'Grad'] : '');
/** Is a gradient's own property (its second colour, its angle) in use: only while its fill or line is a gradient (the angle: a linear one). */
export const gradOn = (d, p) => !d.grad || (d.linear ? gradOf(p, d.grad) === 'linear' : !!gradOf(p, d.grad));
/** Is a chart's own setting in use: a gauge's (gauge: true) on a gauge only, what a gauge has no use for (gauge: false) on the others, and a call-out's
 *  while a data point is called out (Pull out: on a pie or doughnut). */
export const callOn = (d, p) => (d.gauge === undefined || d.gauge === (p?.chart === 'gauge')) && (!d.call || p?.callPoint > 0 || !!p?.anim?.callPoint?.length) && (!d.pie || p?.chart === 'pie' || p?.chart === 'doughnut');
/** Does a look property belong to this kind of art? (on: a kind, or a list of kinds) */
export const onType = (d, type) => (Array.isArray(d.on) ? d.on.includes(type) : d.on === type);

// ---- Blend modes ----
export const BLENDS = [['', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'], ['color-dodge', 'Colour dodge'], ['color-burn', 'Colour burn'], ['soft-light', 'Soft light'], ['difference', 'Difference'], ['luminosity', 'Luminosity']];

// ---- Layer transitions (item.trans = { in, out }) and their usual lengths in seconds ----
export const TRANSITIONS = [['fade', 'Fade'], ['smoke', 'Puff of smoke'], ['beam', 'Transporter beam'], ['pop', 'Pop'], ['blur', 'Blur'], ['wipe', 'Wipe'],
  ['rise', 'Rise'], ['zoom', 'Zoom'], ['fly-left', 'Fly (left)'], ['fly-right', 'Fly (right)'], ['fly-top', 'Fly (top)'], ['fly-bottom', 'Fly (bottom)'],
  ['drop', 'Drop and bounce'], ['spin', 'Spin'], ['flip', 'Flip'], ['boing', 'Boing'], ['wipe-up', 'Wipe up'], ['wipe-down', 'Wipe down'], ['iris', 'Iris'],
  ['sparkle', 'Magic sparkles'], ['glitch', 'Glitch'], ['dissolve', 'Dissolve'], ['melt', 'Melt'], ['pixels', 'Pixel burst'],
  ['slam', 'Slam'], ['zip-left', 'Zip (left)'], ['zip-right', 'Zip (right)'], ['neon', 'Neon flicker'], ['swirl', 'Swirl'], ['burn', 'Burn'], ['ink', 'Ink blot'], ['shatter', 'Shatter'],
  ['blinds', 'Blinds'], ['roll-left', 'Roll (left)'], ['roll-right', 'Roll (right)'], ['stretch', 'Elastic stretch'], ['brush', 'Brush stroke'],
  ['curtain', 'Curtain'], ['diamond', 'Diamond'], ['checker', 'Checkerboard'], ['gust', 'Gust of wind'],
  ['tv', 'TV switch'], ['float', 'Float like a balloon'], ['hop', 'Hop'],
  ['disintegrate', 'Disintegrate'], ['lightning', 'Lightning strike'], ['freeze', 'Freeze and shatter'], ['splash', 'Water splash'],
  ['squash', 'Squash and stretch'], ['scribble', 'Scribble'], ['fold', 'Paper fold'], ['stamp', 'Rubber stamp'], ['spring', 'Spring up']];
export const TRANS_DUR = { fade: 0.6, smoke: 0.9, beam: 1.6, pop: 0.5, blur: 0.8, wipe: 0.8, rise: 0.7, zoom: 0.6, 'fly-left': 0.8, 'fly-right': 0.8, 'fly-top': 0.8, 'fly-bottom': 0.8,
  drop: 1.1, spin: 0.9, flip: 0.7, boing: 0.9, 'wipe-up': 0.8, 'wipe-down': 0.8, iris: 0.8, sparkle: 1.2, glitch: 0.7, dissolve: 1.4, melt: 1.6, pixels: 1,
  slam: 0.7, 'zip-left': 0.6, 'zip-right': 0.6, neon: 1.2, swirl: 1, burn: 1.6, ink: 1.2, shatter: 1.1,
  blinds: 0.9, 'roll-left': 1, 'roll-right': 1, stretch: 1, brush: 1, curtain: 0.9, diamond: 0.9, checker: 1, gust: 1, tv: 0.7, float: 1.6, hop: 1.2,
  disintegrate: 1.6, lightning: 1, freeze: 1.6, splash: 1.2, squash: 1, scribble: 1.4, fold: 1.3, stamp: 0.8, spring: 1.1 };

// ---- Scene transitions (sc.transition = { type, dur, dir }) ----
export const SCENE_TRANS = [['none', 'None'], ['fade', 'Fade'], ['black', 'Fade through black'], ['push', 'Push'], ['wipe', 'Wipe'], ['split', 'Split'], ['reveal', 'Reveal'], ['cover', 'Cover'], ['shape', 'Shape'], ['bars', 'Random bars'], ['zoom', 'Zoom'],
  ['clock', 'Clock wipe'], ['page', 'Page turn'], ['whip', 'Whip pan'], ['glitch', 'Glitch cut'], ['ink', 'Ink spread'],
  ['pixelate', 'Pixelate'], ['flip', 'Card flip'], ['crosszoom', 'Cross zoom'], ['blinds', 'Blinds'],
  ['curtain', 'Theatre curtain'], ['checker', 'Checkerboard'], ['spin', 'Spin'],
  ['dissolve', 'Dissolve'], ['burn', 'Film burn'], ['shatter', 'Shatter'], ['swap', 'Card swap'], ['iris', 'Iris out'], ['doors', 'Barn doors'],
  ['melt', 'Melt'], ['dream', 'Dream ripple'], ['flash', 'Flash'],
  ['star', 'Star wipe'], ['heart', 'Heart wipe'], ['brush', 'Paintbrush wipe'], ['comic', 'Comic panel'], ['venetian', 'Venetian zoom'],
  ['smoke', 'Puff of smoke'], ['ripple', 'Water ripple'], ['kaleido', 'Kaleidoscope'], ['door', 'Through a doorway'], ['origami', 'Origami fold']];
export const SCENE_TRANS_DUR = { fade: 0.7, black: 1, push: 0.8, wipe: 1, split: 1, reveal: 1, cover: 0.8, shape: 1.2, bars: 1, zoom: 0.8, clock: 1.2, page: 1.1, whip: 0.5, glitch: 0.8, ink: 1.4, pixelate: 1.2, flip: 1, crosszoom: 0.9, blinds: 1, curtain: 2.2, checker: 1.1, spin: 1.1,
  dissolve: 1.2, burn: 1.6, shatter: 1.6, swap: 1.1, iris: 1.8, doors: 1.2, melt: 1.6, dream: 1.8, flash: 0.9,
  star: 1.1, heart: 1.3, brush: 1.5, comic: 1.5, venetian: 1.3, smoke: 1.6, ripple: 1.6, kaleido: 2, door: 2, origami: 2 };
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
  iris: { label: 'Iris out', icon: '◉', dur: 2, help: 'A black circle closes in on one spot, holds, and opens again: the cartoon ending, or a "look at this"', props: {
    x: { label: 'On X', dflt: 50, lim: [0, 100], unit: '%', help: 'Where the circle closes in on, across the stage' },
    y: { label: 'On Y', dflt: 40, lim: [0, 100], unit: '%', help: 'Where the circle closes in on, down the stage' },
    size: { label: 'Held open', dflt: 12, lim: [0, 60], unit: '%', help: 'How big the circle stays while it holds: 0 closes it right up' },
    color: { label: 'Colour', type: 'color', dflt: '#000000', help: 'The colour round the circle' } } },
  blackout: { label: 'Blackout', icon: '◼', dur: 1.6, help: 'The lights go out, stay out a moment, and come back: a power cut, a scare, a hidden swap', props: {
    strength: { label: 'Darkness', dflt: 95, lim: [0, 100], unit: '%', help: 'How dark it goes' },
    flicker: { label: 'Flicker', dflt: 40, lim: [0, 100], unit: '%', help: 'How much the lights stutter as they go and come back: 0 is a clean fade' } } },
  glitch: { label: 'Glitch', icon: '▚', dur: 0.7, help: 'The whole picture breaks up for a moment like a bad video signal: jumps, colour shifts and split colours', props: {
    strength: { label: 'Strength', dflt: 60, lim: [1, 100], unit: '%', help: 'How hard it glitches' } } },
  dizzy: { label: 'Dizzy', icon: '꩜', dur: 2.5, help: 'The stage sways and swims out of focus, then steadies: a bump on the head, a potion, waking up', props: {
    strength: { label: 'Strength', dflt: 50, lim: [1, 100], unit: '%', help: 'How far it sways and how blurred it gets' },
    speed: { label: 'Speed', dflt: 0.7, lim: [0.1, 4], unit: 'Hz', help: 'How fast it sways' } } },
  heartbeat: { label: 'Heartbeat', icon: '♥', dur: 2.4, help: 'The stage thumps to a heartbeat, the edges pulsing red: fear, love at first sight, a close call', props: {
    strength: { label: 'Strength', dflt: 60, lim: [1, 100], unit: '%', help: 'How hard each beat thumps' },
    bpm: { label: 'Beats', dflt: 80, lim: [30, 200], unit: '/min', help: 'How fast the heart beats: 60 is calm, 140 is racing' },
    color: { label: 'Colour', type: 'color', dflt: '#c4001c', help: 'The colour that pulses at the edges' } } },
  impact: { label: 'Impact frame', icon: '✸', dur: 0.6, help: 'A few frames flash as a stark black-and-white negative with a jolt, like a cartoon hit: a punch, a crash, a shock', props: {
    strength: { label: 'Strength', dflt: 80, lim: [1, 100], unit: '%', help: 'How stark the frames are and how hard it jolts' } } },
  flashback: { label: 'Flashback', icon: '❀', dur: 4, help: 'The picture goes soft, sepia and hazy round the edges, then comes back: a memory, a dream, long ago', props: {
    strength: { label: 'Strength', dflt: 75, lim: [1, 100], unit: '%', help: 'How faded and hazy it gets' },
    color: { label: 'Haze', type: 'color', dflt: '#fff4dc', help: 'The colour of the haze round the edges' } } },
  roll: { label: 'Barrel roll', icon: '⟳', dur: 1.2, help: 'The whole stage turns right round and lands back: a tumble, a crazy moment, a world turned upside down', props: {
    turns: { label: 'Turns', dflt: 1, lim: [-4, 4], unit: '×', help: 'How many times it turns round: negative turns the other way' },
    zoom: { label: 'Pull back', dflt: 20, lim: [0, 60], unit: '%', help: 'How far the camera pulls back while it turns' } } },
  spotlight: { label: 'Spotlight', icon: '◉', dur: 3, help: 'The lights go down but for a pool of light on one place, then come back up: a reveal, a solo, all eyes on someone', props: {
    strength: { label: 'Dark', dflt: 85, lim: [1, 100], unit: '%', help: 'How dark the rest of the stage goes' },
    x: { label: 'Across', dflt: 50, lim: [0, 100], unit: '%', help: 'Where the light falls, from the left edge' },
    y: { label: 'Down', dflt: 55, lim: [0, 100], unit: '%', help: 'Where the light falls, from the top' },
    size: { label: 'Size', dflt: 22, lim: [5, 80], unit: '%', help: 'How wide the pool of light is, as a percent of the stage\'s width' } } },
  tilt: { label: 'Dutch angle', icon: '⟋', dur: 2.5, help: 'The camera leans over to a tilt, holds it, then straightens: something is wrong, a villain, a twist', props: {
    angle: { label: 'Angle', dflt: 12, lim: [-45, 45], unit: '°', help: 'How far it leans: negative leans the other way' },
    zoom: { label: 'Zoom', dflt: 12, lim: [0, 60], unit: '%', help: 'How far it zooms in, to keep the corners filled' } } },
  trippy: { label: 'Psychedelic', icon: '✺', dur: 3, help: 'The colours run round the rainbow and the stage swims gently: a potion, a fever dream, a far-out moment', props: {
    strength: { label: 'Strength', dflt: 70, lim: [1, 100], unit: '%', help: 'How wild the colours get and how much it swims' },
    speed: { label: 'Speed', dflt: 1, lim: [0.1, 5], unit: '×', help: 'How fast the colours cycle' } } },
  // (explosions and bursts: drawn over the stage, from a point x, y in % of the stage)
  explosion: { label: 'Explosion', icon: '💥', dur: 2, help: 'A blast: a flash, a fireball, flying bits and rolling smoke, and the stage shakes with a boom. A bomb, a failed experiment, a dramatic exit', props: {
    x: { label: 'Across', dflt: 50, lim: [0, 100], unit: '%', help: 'Where it goes off, from the left edge' },
    y: { label: 'Down', dflt: 62, lim: [0, 100], unit: '%', help: 'Where it goes off, from the top' },
    size: { label: 'Size', dflt: 30, lim: [5, 100], unit: '%', help: 'How big the fireball grows, as a percent of the stage\'s width' },
    strength: { label: 'Strength', dflt: 80, lim: [1, 100], unit: '%', help: 'How hard it flashes and shakes' },
    color: { label: 'Colour', type: 'color', dflt: '#ff8a2a', help: 'The colour of the fire: orange, or green for a slime bomb' } } },
  cannon: { label: 'Confetti cannon', icon: '🎉', dur: 3.5, help: 'Confetti blasts up from the bottom corners and flutters down: a win, a birthday, a big announcement', props: {
    side: { label: 'From', dflt: 0, lim: [-1, 1], step: 1, unit: '', help: 'Which corner it fires from: -1 the left, 1 the right, 0 both' },
    amount: { label: 'Amount', dflt: 60, lim: [1, 100], unit: '%', help: 'How much confetti there is' } } },
  fireworks: { label: 'Fireworks burst', icon: '🎆', dur: 2.8, help: 'A rocket bursts into a big ball of sparks that droop and fade as they fall: a celebration, New Year, a happy ending', props: {
    x: { label: 'Across', dflt: 50, lim: [0, 100], unit: '%', help: 'Where it bursts, from the left edge' },
    y: { label: 'Down', dflt: 30, lim: [0, 100], unit: '%', help: 'Where it bursts, from the top' },
    size: { label: 'Size', dflt: 30, lim: [5, 100], unit: '%', help: 'How wide the burst spreads, as a percent of the stage\'s width' },
    color: { label: 'Colour', type: 'color', dflt: '#ffd23a', help: 'The colour of the sparks (some come out a little lighter or warmer)' } } },
  hearts: { label: 'Hearts burst', icon: '💕', dur: 2.4, help: 'Hearts pop out from a spot and float up, wobbling as they fade: love at first sight, a crush, a sweet moment', props: {
    x: { label: 'Across', dflt: 50, lim: [0, 100], unit: '%', help: 'Where they pop out, from the left edge' },
    y: { label: 'Down', dflt: 50, lim: [0, 100], unit: '%', help: 'Where they pop out, from the top' },
    amount: { label: 'Amount', dflt: 50, lim: [1, 100], unit: '%', help: 'How many hearts' },
    color: { label: 'Colour', type: 'color', dflt: '#ff4f7a', help: 'The colour of the hearts' } } },
  sparkles: { label: 'Sparkle burst', icon: '✨', dur: 1.8, help: 'Twinkling stars burst out from a spot and fade: magic, a wish granted, something brand new and shiny', props: {
    x: { label: 'Across', dflt: 50, lim: [0, 100], unit: '%', help: 'Where they burst from, from the left edge' },
    y: { label: 'Down', dflt: 45, lim: [0, 100], unit: '%', help: 'Where they burst from, from the top' },
    size: { label: 'Spread', dflt: 25, lim: [5, 100], unit: '%', help: 'How far they fly out, as a percent of the stage\'s width' },
    amount: { label: 'Amount', dflt: 60, lim: [1, 100], unit: '%', help: 'How many sparkles' },
    color: { label: 'Colour', type: 'color', dflt: '#fff1a8', help: 'The colour of the sparkles: gold, white, pink for a fairy' } } },
  // (time tricks)
  freeze: { label: 'Freeze frame', icon: '⏸', dur: 2.5, help: 'A record scratch, a snap in, and everyone holds still in a washed-out frame: "Yep, that\'s me. You\'re probably wondering how I got here"', props: {
    strength: { label: 'Washed out', dflt: 60, lim: [0, 100], unit: '%', help: 'How faded and pale the held frame looks' },
    zoom: { label: 'Snap in', dflt: 8, lim: [0, 40], unit: '%', help: 'How far the camera snaps in as it freezes' } } },
  slowmo: { label: 'Slow motion', icon: '🐌', dur: 3, help: 'Everyone slows right down, the picture goes soft and cool and the camera creeps in: a dramatic leap, a near miss, a cake about to hit the floor', props: {
    speed: { label: 'Speed', dflt: 25, lim: [0, 100], unit: '%', help: 'How fast the puppets move while it is slow: 25 is a quarter speed, 0 stops them' },
    strength: { label: 'Look', dflt: 60, lim: [0, 100], unit: '%', help: 'How soft and cool the picture goes' } } },
  rewind: { label: 'VHS rewind', icon: '⏪', dur: 1.8, help: 'The picture rewinds like an old video tape: tracking bands, jitter, washed-out colours and ◀◀ in the corner. "Let\'s go back a bit"', props: {
    strength: { label: 'Strength', dflt: 70, lim: [1, 100], unit: '%', help: 'How messy the tape gets' } } },
  timecard: { label: 'Time card', icon: '🕰', dur: 3, help: 'A title card fills the stage with a few words, then fades away: "Some time later…", "Meanwhile…", "Three days earlier"', props: {
    text: { label: 'Words', type: 'text', dflt: 'Some time later…', help: 'What the card says' },
    color: { label: 'Card', type: 'color', dflt: '#17120c', help: 'The colour of the card' },
    ink: { label: 'Letters', type: 'color', dflt: '#f4e6c4', help: 'The colour of the words' } } },
  // (camera moves)
  whip: { label: 'Whip pan', icon: '⇉', dur: 0.7, help: 'The camera whips off to one side in a blur and snaps back: a quick look at something, a change of mind, comic timing', props: {
    side: { label: 'Towards', dflt: 1, lim: [-1, 1], step: 2, unit: '', help: 'Which way it whips: 1 to the right, -1 to the left' },
    strength: { label: 'Strength', dflt: 70, lim: [1, 100], unit: '%', help: 'How far it swings and how blurred it gets' } } },
  rack: { label: 'Rack focus', icon: '◎', dur: 1.4, help: 'The picture starts out of focus and pulls sharp: waking up, coming round, seeing clearly at last', props: {
    blur: { label: 'Blur', dflt: 14, lim: [1, 60], unit: 'px', help: 'How out of focus it starts (px on a 1000 px wide stage)' } } },
  speedlines: { label: 'Speed lines', icon: '✺', dur: 1.6, help: 'Comic-book lines rush in round a spot and the camera leans in: shock, a sudden idea, a big moment, all eyes here', props: {
    x: { label: 'Across', dflt: 50, lim: [0, 100], unit: '%', help: 'The spot the lines point at, from the left edge' },
    y: { label: 'Down', dflt: 45, lim: [0, 100], unit: '%', help: 'The spot the lines point at, from the top' },
    amount: { label: 'Lines', dflt: 60, lim: [1, 100], unit: '%', help: 'How many lines there are' },
    color: { label: 'Colour', type: 'color', dflt: '#ffffff', help: 'The colour of the lines: white, or black on a bright stage' } } },
  push: { label: 'Push in', icon: '⊕', dur: 4, help: 'The camera slowly pushes in on a spot, holds, and eases back: a dramatic realisation, tension, a close-up', props: {
    amount: { label: 'Amount', dflt: 25, lim: [2, 150], unit: '%', help: 'How far it pushes in' },
    x: { label: 'Towards X', dflt: 50, lim: [0, 100], unit: '%', help: 'Where it pushes in towards, across the stage' },
    y: { label: 'Towards Y', dflt: 40, lim: [0, 100], unit: '%', help: 'Where it pushes in towards, down the stage' } } },
  // (screen hits)
  crack: { label: 'Screen crack', icon: '🗲', dur: 2.5, help: 'Something hits the screen and the glass cracks from that spot, then the cracks fade: a ball in the face, a breaking point, a fourth-wall gag', props: {
    x: { label: 'Across', dflt: 55, lim: [0, 100], unit: '%', help: 'Where it hits, from the left edge' },
    y: { label: 'Down', dflt: 40, lim: [0, 100], unit: '%', help: 'Where it hits, from the top' },
    size: { label: 'Size', dflt: 45, lim: [5, 150], unit: '%', help: 'How far the cracks run, as a percent of the stage\'s width' } } },
  splat: { label: 'Ink splat', icon: '✹', dur: 2.6, help: 'A blob of ink splats on the screen, drips, and fades: a squid, a pie in the face, a messy mistake', props: {
    x: { label: 'Across', dflt: 50, lim: [0, 100], unit: '%', help: 'Where it splats, from the left edge' },
    y: { label: 'Down', dflt: 42, lim: [0, 100], unit: '%', help: 'Where it splats, from the top' },
    size: { label: 'Size', dflt: 35, lim: [5, 120], unit: '%', help: 'How big the splat is, as a percent of the stage\'s width' },
    color: { label: 'Colour', type: 'color', dflt: '#141018', help: 'The colour of the ink: black, or pink for a custard pie' } } },
  white: { label: 'Fade to white', icon: '◻', dur: 2, help: 'The stage fades out to white (or any colour), holds, and fades back: a dream, heaven, a blinding light, the end of a memory', props: {
    strength: { label: 'Strength', dflt: 100, lim: [1, 100], unit: '%', help: 'How fully it fades' },
    color: { label: 'Colour', type: 'color', dflt: '#ffffff', help: 'The colour it fades to' } } },
  paparazzi: { label: 'Paparazzi', icon: '📸', dur: 2, help: 'Camera flashes pop all over the stage with the clicks of shutters: a star arrives, the red carpet, a scandal', props: {
    amount: { label: 'Flashes', dflt: 60, lim: [1, 100], unit: '%', help: 'How many cameras are flashing' } } },
  // (the ground moves)
  earthquake: { label: 'Earthquake', icon: '🌋', dur: 4, help: 'The ground rumbles and rolls for a few seconds while dust and grit fall from above: a monster coming, a quake, something huge underground', props: {
    strength: { label: 'Strength', dflt: 22, lim: [1, 80], unit: 'px', help: 'How far it rolls (px on a 1000 px wide stage)' },
    amount: { label: 'Dust', dflt: 50, lim: [0, 100], unit: '%', help: 'How much dust and grit falls' } } },
  stomp: { label: 'Ground pound', icon: '🦶', dur: 1.2, help: 'One huge thud: the stage drops, bounces and puffs dust along the ground. A giant\'s footstep, a landing, a piano falling', props: {
    strength: { label: 'Strength', dflt: 70, lim: [1, 100], unit: '%', help: 'How hard it lands' },
    color: { label: 'Dust', type: 'color', dflt: '#b9a68c', help: 'The colour of the dust it kicks up' } } },
  shockwave: { label: 'Shockwave', icon: '◎', dur: 1.2, help: 'A ring of force bursts out from a spot across the stage: a superpower, a sonic boom, a spell going off', props: {
    x: { label: 'Across', dflt: 50, lim: [0, 100], unit: '%', help: 'Where it starts, from the left edge' },
    y: { label: 'Down', dflt: 55, lim: [0, 100], unit: '%', help: 'Where it starts, from the top' },
    size: { label: 'Size', dflt: 90, lim: [10, 200], unit: '%', help: 'How far the ring travels, as a percent of the stage\'s width' },
    strength: { label: 'Strength', dflt: 70, lim: [1, 100], unit: '%', help: 'How bright the ring is and how hard it pushes' },
    color: { label: 'Colour', type: 'color', dflt: '#bfe6ff', help: 'The colour of the ring' } } },
  pow: { label: 'Comic burst', icon: '💢', dur: 1.6, help: 'A comic-book starburst pops up with a word in it: "POW!", "BAM!", "ZAP!", "OOPS!"', props: {
    text: { label: 'Word', type: 'text', dflt: 'POW!', help: 'The word in the burst' },
    x: { label: 'Across', dflt: 50, lim: [0, 100], unit: '%', help: 'Where it pops up, from the left edge' },
    y: { label: 'Down', dflt: 40, lim: [0, 100], unit: '%', help: 'Where it pops up, from the top' },
    size: { label: 'Size', dflt: 34, lim: [5, 100], unit: '%', help: 'How big the burst is, as a percent of the stage\'s width' },
    color: { label: 'Burst', type: 'color', dflt: '#ffd23a', help: 'The colour of the starburst' },
    ink: { label: 'Letters', type: 'color', dflt: '#e3202b', help: 'The colour of the word' } } },
  // (things falling, rising, flying past)
  money: { label: 'Money rain', icon: '💸', dur: 4, help: 'Bank notes flutter down and coins tumble with a ka-ching: a jackpot, a big win, getting rich quick', props: {
    amount: { label: 'Amount', dflt: 60, lim: [1, 100], unit: '%', help: 'How much money falls' },
    coins: { label: 'Coins', dflt: 35, lim: [0, 100], unit: '%', help: 'How much of it is coins rather than notes' } } },
  balloons: { label: 'Balloons', icon: '🎈', dur: 5, help: 'A bunch of balloons floats up from below and away past the top: a party, a surprise, a happy ending', props: {
    amount: { label: 'Amount', dflt: 50, lim: [1, 100], unit: '%', help: 'How many balloons' },
    size: { label: 'Size', dflt: 50, lim: [10, 100], unit: '%', help: 'How big they are' } } },
  meteor: { label: 'Shooting star', icon: '🌠', dur: 1.8, help: 'A shooting star streaks across the sky, leaving a trail of sparkles: make a wish, a sign, a magic moment', props: {
    side: { label: 'Towards', dflt: 1, lim: [-1, 1], step: 2, unit: '', help: 'Which way it flies: 1 to the right, -1 to the left' },
    y: { label: 'Height', dflt: 22, lim: [0, 80], unit: '%', help: 'How high across the sky it flies, from the top' },
    color: { label: 'Colour', type: 'color', dflt: '#fff4c2', help: 'The colour of the star and its trail' } } },
  rainbow: { label: 'Rainbow', icon: '🌈', dur: 5, help: 'A rainbow sweeps across the sky, glows, and fades: after the storm, good news, a wish come true', props: {
    y: { label: 'Top', dflt: 18, lim: [-20, 80], unit: '%', help: 'How high the top of the bow is, from the top of the stage' },
    size: { label: 'Size', dflt: 55, lim: [10, 120], unit: '%', help: 'How wide the bow is (its radius), as a percent of the stage\'s width' },
    strength: { label: 'Strength', dflt: 65, lim: [1, 100], unit: '%', help: 'How bright it is' } } },
  wind: { label: 'Gust of wind', icon: '🍃', dur: 2.5, help: 'A gust blows across the stage: streaks of air and tumbling leaves, and the camera sways. A storm coming, a fast exit, a door blown open', props: {
    side: { label: 'Towards', dflt: 1, lim: [-1, 1], step: 2, unit: '', help: 'Which way it blows: 1 to the right, -1 to the left' },
    strength: { label: 'Strength', dflt: 60, lim: [1, 100], unit: '%', help: 'How hard it blows (and how many leaves)' },
    color: { label: 'Leaves', type: 'color', dflt: '#c8792e', help: 'The colour of the leaves' } } },
  // (lights and screens)
  alarm: { label: 'Red alert', icon: '🚨', dur: 3, help: 'Red light pulses over the stage with a wailing siren: danger, a break-in, the self-destruct button', props: {
    speed: { label: 'Speed', dflt: 1.5, lim: [0.2, 5], unit: 'Hz', help: 'How many times a second it pulses' },
    strength: { label: 'Strength', dflt: 70, lim: [1, 100], unit: '%', help: 'How strong the light is (and how loud the siren)' },
    color: { label: 'Colour', type: 'color', dflt: '#ff1f2d', help: 'The colour of the light: red, or amber for a warning' } } },
  countdown: { label: 'Countdown', icon: '⏳', dur: 3.5, help: 'An old film leader counts down 3, 2, 1 with a beep for each number and a sweeping hand: the show is about to start', props: {
    from: { label: 'From', dflt: 3, lim: [1, 10], step: 1, unit: '', help: 'The number it counts down from (each number gets an equal share of the time)' },
    color: { label: 'Film', type: 'color', dflt: '#d8c9a8', help: 'The colour of the leader' } } },
  tvoff: { label: 'TV switch-off', icon: '📺', dur: 1.6, help: 'The picture collapses to a line and a dot like an old TV switching off, stays dark, then switches back on', props: {
    hold: { label: 'Dark', dflt: 30, lim: [0, 80], unit: '%', help: 'How much of its time it stays dark between going off and coming back on' },
    color: { label: 'Glow', type: 'color', dflt: '#e4f4ff', help: 'The colour of the glowing line and dot' } } },
  drain: { label: 'Colour drain', icon: '◐', dur: 3, help: 'All the colour drains out of the picture, holds, and comes back: sadness, a bad memory, the life going out of the party', props: {
    strength: { label: 'Strength', dflt: 100, lim: [1, 100], unit: '%', help: 'How much colour drains away' } } },
  glory: { label: 'Glory rays', icon: '🌟', dur: 3.5, help: 'Heavenly rays of light beam down and turn slowly with a choir\'s "aah": a revelation, a miracle, the perfect sandwich', props: {
    x: { label: 'Across', dflt: 50, lim: [0, 100], unit: '%', help: 'Where the rays come from, from the left edge' },
    y: { label: 'Down', dflt: -5, lim: [-30, 100], unit: '%', help: 'Where the rays come from, from the top (below 0 is above the stage)' },
    strength: { label: 'Strength', dflt: 70, lim: [1, 100], unit: '%', help: 'How bright the rays are (and how loud the choir)' },
    color: { label: 'Colour', type: 'color', dflt: '#fff0b0', help: 'The colour of the light' } } },
  caption: { label: 'Location caption', icon: '⌨', dur: 4, help: 'Words type themselves out in the corner with typewriter clicks, then fade: "Paris, 1923", "Secret base — 3 a.m."', props: {
    text: { label: 'Words', type: 'text', dflt: 'Paris, 1923', help: 'What it types' },
    ink: { label: 'Letters', type: 'color', dflt: '#ffffff', help: 'The colour of the words' },
    y: { label: 'Down', dflt: 86, lim: [5, 95], unit: '%', help: 'How far down the stage the words sit' } } },
  censor: { label: 'Censored', icon: '🙊', dur: 1.5, help: 'A blurred box (or a black bar) covers a spot with a bleep: a rude word, a rude gesture, a secret', props: {
    x: { label: 'Across', dflt: 50, lim: [0, 100], unit: '%', help: 'The middle of the box, from the left edge' },
    y: { label: 'Down', dflt: 40, lim: [0, 100], unit: '%', help: 'The middle of the box, from the top' },
    width: { label: 'Width', dflt: 22, lim: [2, 100], unit: '%', help: 'How wide the box is, as a percent of the stage\'s width' },
    height: { label: 'Height', dflt: 14, lim: [2, 100], unit: '%', help: 'How tall the box is, as a percent of the stage\'s height' },
    bar: { label: 'Black bar', dflt: 0, lim: [0, 1], step: 1, unit: '', help: '0 blurs what is under the box; 1 covers it with a black bar' },
    bleep: { label: 'Bleep', dflt: 1, lim: [0, 1], step: 1, unit: '', help: '1 bleeps; 0 is silent' } } },
};
/** The [action] names that fire a stage event (lower case) → its type. */
export const EVENT_TAGS = { shake: 'shake', lightning: 'lightning', flash: 'flash', zoompunch: 'zoomPunch', punch: 'zoomPunch', iris: 'iris', irisout: 'iris', blackout: 'blackout', lightsout: 'blackout', glitch: 'glitch', dizzy: 'dizzy', woozy: 'dizzy',
  heartbeat: 'heartbeat', heart: 'heartbeat', impact: 'impact', hit: 'impact', flashback: 'flashback', memory: 'flashback', roll: 'roll', barrelroll: 'roll',
  spotlight: 'spotlight', spot: 'spotlight', tilt: 'tilt', dutch: 'tilt', trippy: 'trippy', psychedelic: 'trippy',
  explosion: 'explosion', explode: 'explosion', boom: 'explosion', cannon: 'cannon', confetti: 'cannon', fireworks: 'fireworks', firework: 'fireworks',
  hearts: 'hearts', inlove: 'hearts', sparkles: 'sparkles', sparkle: 'sparkles', freeze: 'freeze', freezeframe: 'freeze', slowmo: 'slowmo', slowmotion: 'slowmo',
  rewind: 'rewind', timecard: 'timecard', later: 'timecard', whip: 'whip', whippan: 'whip', rack: 'rack', rackfocus: 'rack', focus: 'rack',
  speedlines: 'speedlines', pushin: 'push', push: 'push', crack: 'crack', splat: 'splat', fadewhite: 'white', whiteout: 'white', paparazzi: 'paparazzi', flashes: 'paparazzi',
  earthquake: 'earthquake', quake: 'earthquake', stomp: 'stomp', groundpound: 'stomp', thud: 'stomp', shockwave: 'shockwave', pow: 'pow', bam: 'pow', comicburst: 'pow',
  money: 'money', moneyrain: 'money', jackpot: 'money', balloons: 'balloons', meteor: 'meteor', shootingstar: 'meteor', rainbow: 'rainbow', wind: 'wind', windy: 'wind',
  alarm: 'alarm', redalert: 'alarm', countdown: 'countdown', tvoff: 'tvoff', switchoff: 'tvoff', drain: 'drain', colourdrain: 'drain', colordrain: 'drain',
  glory: 'glory', hallelujah: 'glory', caption: 'caption', location: 'caption', censor: 'censor', censored: 'censor', bleep: 'censor' };

// ---- Built-in fonts and shapes (art the editor draws itself) ----
export const FONTS = [['sans', 'Sans', 'system-ui, -apple-system, "Segoe UI", sans-serif'], ['rounded', 'Rounded', '"Arial Rounded MT Bold", "Nunito", system-ui, sans-serif'],
  ['serif', 'Serif', 'Georgia, "Times New Roman", serif'], ['hand', 'Handwritten', '"Chalkboard SE", "Comic Sans MS", "Marker Felt", cursive'],
  ['typewriter', 'Typewriter', '"American Typewriter", "Courier New", monospace'], ['poster', 'Poster', 'Impact, "Arial Black", sans-serif']];
export const SHAPES = [['rect', 'Rectangle', 0.6], ['round', 'Rounded rectangle', 0.6], ['ellipse', 'Ellipse', 0.65], ['triangle', 'Triangle', 0.87], ['star', 'Star', 0.95], ['polygon', 'Polygon', 0.866],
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
  fireflies: { g: 'fireflies', label: 'Amount', dflt: 40, lim: [0, 100], help: 'How many fireflies drift about' },
  firefliesSize: { g: 'fireflies', label: 'Size', dflt: 45, lim: [5, 100], help: 'How big their glow is' },
  firefliesSpeed: { g: 'fireflies', label: 'Wander', dflt: 35, lim: [0, 100], help: 'How fast they wander' },
  firefliesColor: { g: 'fireflies', label: 'Colour', type: 'color', dflt: '#d8ff6a', help: 'The colour of their light: yellow-green fireflies, blue for magic, gold for wishes' },
  embers: { g: 'embers', label: 'Amount', dflt: 45, lim: [0, 100], help: 'How many sparks rise' },
  embersWind: { g: 'embers', label: 'Wind', dflt: 15, lim: [-100, 100], help: 'How much they blow sideways as they rise: negative to the left' },
  embersGlow: { g: 'embers', label: 'Fire glow', dflt: 45, lim: [0, 100], help: 'A warm, flickering light from below, as if a fire were just off the stage' },
  embersColor: { g: 'embers', label: 'Colour', type: 'color', dflt: '#ff8a2a', help: 'The colour of the sparks and the glow' },
  dust: { g: 'dust', label: 'Amount', dflt: 45, lim: [0, 100], help: 'How many specks of dust hang in the air' },
  dustSize: { g: 'dust', label: 'Size', dflt: 35, lim: [5, 100], help: 'How big the specks are' },
  dustDrift: { g: 'dust', label: 'Drift', dflt: 30, lim: [0, 100], help: 'How fast they float about' },
  dustColor: { g: 'dust', label: 'Colour', type: 'color', dflt: '#fff3d6', help: 'Their colour: warm sunlight in an attic, grey in a cellar' },
  lamp: { g: 'lamp', label: 'Darkness', dflt: 70, lim: [0, 100], help: 'How dark the stage is outside the pool of light' },
  lampX: { g: 'lamp', label: 'X', dflt: 50, lim: [-50, 150], help: 'Where the pool of light is, across the stage. Keyframe it to follow a puppet' },
  lampY: { g: 'lamp', label: 'Y', dflt: 55, lim: [-50, 150], help: 'Where the pool of light is, down the stage' },
  lampSize: { g: 'lamp', label: 'Size', dflt: 22, lim: [2, 100], help: 'How wide the pool of light is, as a percent of the stage\'s width' },
  lampSoft: { g: 'lamp', label: 'Softness', dflt: 35, lim: [0, 100], help: 'How gradual the edge of the pool is: 0 is a hard theatre follow-spot' },
  lampColor: { g: 'lamp', label: 'Colour', type: 'color', dflt: '#fff1cf', help: 'The colour of the light: warm white for a spotlight, blue for moonlight' },
  stars: { g: 'stars', label: 'Amount', dflt: 50, lim: [0, 100], help: 'How many stars there are' },
  starsLow: { g: 'stars', label: 'Down to', dflt: 60, lim: [10, 100], help: 'How far down the stage they go, as a percent of its height: keep them above the horizon' },
  starsTwinkle: { g: 'stars', label: 'Twinkle', dflt: 50, lim: [0, 100], help: 'How much they twinkle' },
  starsShoot: { g: 'stars', label: 'Shooting stars', dflt: 25, lim: [0, 100], help: 'How often a shooting star streaks across: 0 for none' },
  starsColor: { g: 'stars', label: 'Colour', type: 'color', dflt: '#fffbe8', help: 'The colour of the stars' },
  disco: { g: 'disco', label: 'Lights', dflt: 50, lim: [0, 100], help: 'How many coloured spots sweep about' },
  discoDim: { g: 'disco', label: 'Room dark', dflt: 45, lim: [0, 100], help: 'How dark the room is round the lights' },
  discoSpeed: { g: 'disco', label: 'Speed', dflt: 40, lim: [0, 100], help: 'How fast the lights sweep' },
  discoSize: { g: 'disco', label: 'Size', dflt: 40, lim: [5, 100], help: 'How big the spots are' },
  search: { g: 'search', label: 'Strength', dflt: 60, lim: [0, 100], help: 'How bright the beams are' },
  searchCount: { g: 'search', label: 'Beams', dflt: 3, lim: [1, 8], step: 1, unit: '', help: 'How many searchlights there are' },
  searchSpeed: { g: 'search', label: 'Speed', dflt: 30, lim: [0, 100], help: 'How fast they swing' },
  searchColor: { g: 'search', label: 'Colour', type: 'color', dflt: '#e9f2ff', help: 'The colour of the beams: white for a premiere, yellow for a prison break' },
  aurora: { g: 'aurora', label: 'Amount', dflt: 60, lim: [0, 100], help: 'How bright the northern lights are' },
  auroraLow: { g: 'aurora', label: 'Down to', dflt: 55, lim: [10, 100], help: 'How far down the stage the curtains of light hang, as a percent of its height' },
  auroraSpeed: { g: 'aurora', label: 'Speed', dflt: 35, lim: [0, 100], help: 'How fast the curtains ripple and drift' },
  auroraColor: { g: 'aurora', label: 'Colour', type: 'color', dflt: '#3dffa8', help: 'The main colour of the lights' },
  auroraColor2: { g: 'aurora', label: 'Edge colour', type: 'color', dflt: '#b05cff', help: 'The colour at the tops of the curtains' },
  clouds: { g: 'clouds', label: 'Amount', dflt: 50, lim: [0, 100], help: 'How many clouds drift across' },
  cloudsLow: { g: 'clouds', label: 'Down to', dflt: 45, lim: [10, 100], help: 'How far down the stage they drift, as a percent of its height' },
  cloudsSize: { g: 'clouds', label: 'Size', dflt: 50, lim: [5, 100], help: 'How big the clouds are' },
  cloudsSpeed: { g: 'clouds', label: 'Speed', dflt: 25, lim: [0, 100], help: 'How fast the wind carries them: 0 holds them still' },
  cloudsColor: { g: 'clouds', label: 'Colour', type: 'color', dflt: '#ffffff', help: 'The colour of the clouds: white, grey for rain, pink at sunset' },
  cctv: { g: 'cctv', label: 'Strength', dflt: 70, lim: [0, 100], help: 'How grainy, grey and washed-out the picture is' },
  cctvTint: { g: 'cctv', label: 'Tint', type: 'color', dflt: '#c4f5d4', help: 'The colour the old camera gives everything: a faint green, grey or blue' },
  cctvCam: { g: 'cctv', label: 'Camera', dflt: 3, lim: [1, 99], step: 1, unit: '', help: 'The camera number in the corner' },
  cctvFish: { g: 'cctv', label: 'Fisheye', dflt: 50, lim: [0, 100], help: 'How dark and rounded the edges of the cheap wide lens are' },
  vhs: { g: 'vhs', label: 'Strength', dflt: 60, lim: [0, 100], help: 'How soft, bled and over-bright the colours are, like an old home video' },
  vhsNoise: { g: 'vhs', label: 'Tracking', dflt: 35, lim: [0, 100], help: 'How much the tape\'s noisy tracking band and jittering lines show' },
  vhsYear: { g: 'vhs', label: 'Year', dflt: 1994, lim: [1970, 2040], step: 1, unit: '', help: 'The year in the date stamp in the corner' },
  binocSize: { g: 'binoc', label: 'Size', dflt: 36, lim: [5, 100], help: 'How big each eyepiece is, as a percent of the stage\'s width' },
  binocX: { g: 'binoc', label: 'X', dflt: 50, lim: [-20, 120], help: 'Where they look, across the stage. Keyframe it to scan about' },
  binocY: { g: 'binoc', label: 'Y', dflt: 50, lim: [-20, 120], help: 'Where they look, down the stage' },
  binocSoft: { g: 'binoc', label: 'Softness', dflt: 20, lim: [0, 100], help: 'How soft the edge of the eyepieces is' },
  binocColor: { g: 'binoc', label: 'Colour', type: 'color', dflt: '#000000', help: 'The colour round the eyepieces' },
  scopeSize: { g: 'scope', label: 'Size', dflt: 44, lim: [5, 120], help: 'How big the round view is, as a percent of the stage\'s width' },
  scopeX: { g: 'scope', label: 'X', dflt: 50, lim: [-20, 120], help: 'Where it looks, across the stage. Keyframe it to scan about' },
  scopeY: { g: 'scope', label: 'Y', dflt: 50, lim: [-20, 120], help: 'Where it looks, down the stage' },
  scopeCross: { g: 'scope', label: 'Crosshairs', dflt: 0, lim: [0, 100], help: 'How strongly crosshairs and marks show in the view: 0 for a plain telescope' },
  scopeColor: { g: 'scope', label: 'Colour', type: 'color', dflt: '#000000', help: 'The colour round the view' },
  keyholeSize: { g: 'keyhole', label: 'Size', dflt: 46, lim: [5, 150], help: 'How tall the keyhole is, as a percent of the stage\'s height' },
  keyholeX: { g: 'keyhole', label: 'X', dflt: 50, lim: [-20, 120], help: 'Where the keyhole is, across the stage' },
  keyholeY: { g: 'keyhole', label: 'Y', dflt: 50, lim: [-20, 120], help: 'Where the keyhole is, down the stage' },
  keyholeSoft: { g: 'keyhole', label: 'Softness', dflt: 15, lim: [0, 100], help: 'How soft its edge is' },
  keyholeColor: { g: 'keyhole', label: 'Door', type: 'color', dflt: '#120c08', help: 'The colour of the door round it' },
  haze: { g: 'haze', label: 'Strength', dflt: 50, lim: [0, 100], help: 'How strongly the hot air bends what is behind it' },
  hazeSize: { g: 'haze', label: 'Ripple size', dflt: 40, lim: [5, 100], help: 'How big the ripples of hot air are' },
  hazeHeight: { g: 'haze', label: 'Height', dflt: 60, lim: [10, 100], help: 'How far up from the ground it rises, as a percent of the stage\'s height' },
  hazeSpeed: { g: 'haze', label: 'Speed', dflt: 50, lim: [0, 100], help: 'How fast the air shimmers' },
  sand: { g: 'sand', label: 'Amount', dflt: 55, lim: [0, 100], help: 'How thick the sandstorm is: a dusty wind to a wall of sand' },
  sandWind: { g: 'sand', label: 'Wind', dflt: 70, lim: [-100, 100], help: 'How hard and which way it blows: negative to the left' },
  sandColor: { g: 'sand', label: 'Colour', type: 'color', dflt: '#d29b55', help: 'The colour of the sand or dust: golden desert, red Mars, grey ash' },
  hail: { g: 'hail', label: 'Amount', dflt: 50, lim: [0, 100], help: 'How hard it hails' },
  hailSize: { g: 'hail', label: 'Size', dflt: 40, lim: [5, 100], help: 'How big the hailstones are' },
  hailGround: { g: 'hail', label: 'Ground', dflt: 92, lim: [30, 110], help: 'Where they hit the ground and bounce, as a percent down the stage' },
  hailColor: { g: 'hail', label: 'Colour', type: 'color', dflt: '#eef6ff', help: 'The colour of the hailstones' },
  drops: { g: 'drops', label: 'Amount', dflt: 45, lim: [0, 100], help: 'How many raindrops are on the lens' },
  dropsSize: { g: 'drops', label: 'Size', dflt: 45, lim: [5, 100], help: 'How big the drops are' },
  dropsRun: { g: 'drops', label: 'Run', dflt: 40, lim: [0, 100], help: 'How often drops run down the glass: 0 keeps them still' },
  dropsMist: { g: 'drops', label: 'Mist', dflt: 25, lim: [0, 100], help: 'How misted up and soft the glass makes the stage behind' },
  police: { g: 'police', label: 'Strength', dflt: 70, lim: [0, 100], help: 'How bright the flashing lights are' },
  policeSpeed: { g: 'police', label: 'Speed', dflt: 50, lim: [0, 100], help: 'How fast they flash' },
  policeDark: { g: 'police', label: 'Night', dflt: 35, lim: [0, 100], help: 'How dark the street is round the lights' },
  policeColor: { g: 'police', label: 'Left', type: 'color', dflt: '#ff1f3d', help: 'The colour of the lights from the left' },
  policeColor2: { g: 'police', label: 'Right', type: 'color', dflt: '#1f5bff', help: 'The colour of the lights from the right' },
  candle: { g: 'candle', label: 'Darkness', dflt: 60, lim: [0, 100], help: 'How dark the room is beyond the candle\'s glow' },
  candleX: { g: 'candle', label: 'X', dflt: 50, lim: [-50, 150], help: 'Where the candle is, across the stage' },
  candleY: { g: 'candle', label: 'Y', dflt: 70, lim: [-50, 150], help: 'Where the candle is, down the stage' },
  candleSize: { g: 'candle', label: 'Reach', dflt: 45, lim: [5, 150], help: 'How far its light reaches, as a percent of the stage\'s width' },
  candleFlicker: { g: 'candle', label: 'Flicker', dflt: 50, lim: [0, 100], help: 'How much the flame flickers' },
  candleColor: { g: 'candle', label: 'Colour', type: 'color', dflt: '#ffad5c', help: 'The colour of its light: candle orange, lamp yellow' },
  spooky: { g: 'spooky', label: 'Strength', dflt: 60, lim: [0, 100], help: 'How cold, sickly and dark the light is' },
  spookyMist: { g: 'spooky', label: 'Mist', dflt: 50, lim: [0, 100], help: 'How much glowing mist creeps along the ground' },
  spookyColor: { g: 'spooky', label: 'Colour', type: 'color', dflt: '#7dffa4', help: 'The colour of the mist and the tint: ghostly green, violet, icy blue' },
  nvg: { g: 'nvg', label: 'Strength', dflt: 85, lim: [0, 100], help: 'How far the whole stage is seen through night-vision goggles' },
  nvgGrain: { g: 'nvg', label: 'Grain', dflt: 40, lim: [0, 100], help: 'How much the picture fizzes with noise' },
  nvgMask: { g: 'nvg', label: 'Goggles', dflt: 0, lim: [0, 100], help: 'How strongly the goggles\' two round eyepieces frame the view: 0 for none' },
  nvgColor: { g: 'nvg', label: 'Colour', type: 'color', dflt: '#62ff6e', help: 'The colour of the screen: phosphor green, or white for newer goggles' },
  heatcam: { g: 'heatcam', label: 'Strength', dflt: 90, lim: [0, 100], help: 'How far the whole stage is seen through a heat camera' },
  heatcamHeat: { g: 'heatcam', label: 'Heat', dflt: 0, lim: [-60, 60], help: 'Warmer or colder: more makes everything glow hotter' },
  warp: { g: 'warp', label: 'Amount', dflt: 60, lim: [0, 100], help: 'How many stars streak past' },
  warpSpeed: { g: 'warp', label: 'Speed', dflt: 60, lim: [0, 100], help: 'How fast: from cruising past the stars to the jump to light speed' },
  warpX: { g: 'warp', label: 'X', dflt: 50, lim: [-20, 120], help: 'Where they stream out from, across the stage' },
  warpY: { g: 'warp', label: 'Y', dflt: 45, lim: [-20, 120], help: 'Where they stream out from, down the stage' },
  warpColor: { g: 'warp', label: 'Colour', type: 'color', dflt: '#cfe4ff', help: 'The colour of the streaks' },
  code: { g: 'code', label: 'Amount', dflt: 55, lim: [0, 100], help: 'How many columns of code fall' },
  codeSpeed: { g: 'code', label: 'Speed', dflt: 50, lim: [0, 100], help: 'How fast they fall' },
  codeSize: { g: 'code', label: 'Size', dflt: 40, lim: [5, 100], help: 'How big the characters are' },
  codeDark: { g: 'code', label: 'Dark', dflt: 50, lim: [0, 100], help: 'How dark the stage goes behind the code' },
  codeColor: { g: 'code', label: 'Colour', type: 'color', dflt: '#3dff7a', help: 'The colour of the code' },
  sparkle: { g: 'sparkle', label: 'Amount', dflt: 45, lim: [0, 100], help: 'How many sparkles twinkle in the air' },
  sparkleSize: { g: 'sparkle', label: 'Size', dflt: 45, lim: [5, 100], help: 'How big the sparkles are' },
  sparkleDrift: { g: 'sparkle', label: 'Drift', dflt: 35, lim: [0, 100], help: 'How fast they float up and about' },
  sparkleColor: { g: 'sparkle', label: 'Colour', type: 'color', dflt: '#ffe6a3', help: 'Their colour: gold for magic, pink for a fairy, blue for ice' },
  fireworks: { g: 'fireworks', label: 'Amount', dflt: 50, lim: [0, 100], help: 'How often a firework goes up' },
  fireworksSize: { g: 'fireworks', label: 'Size', dflt: 50, lim: [5, 100], help: 'How big the bursts are' },
  fireworksLow: { g: 'fireworks', label: 'Down to', dflt: 55, lim: [10, 100], help: 'How far down the stage they burst, as a percent of its height: keep them in the sky' },
};

/** The scene transitions that come in from a side (sc.transition.dir). */
export const DIR_TRANSITIONS = ['push', 'wipe', 'reveal', 'cover', 'whip', 'brush', 'comic'];

/** The cast kind of a narrator: a cast member that is only a voice. It has a layer in a scene (its in and out) and lines on it, but nothing on the stage. */
export const NARRATOR = 'narrator';
export const isNarrator = (c) => c?.kind === NARRATOR;

// ---- the sides a puppet can be drawn from (its profiles) --------------------------------------------------------------------
// The front is puppet.svg, and every puppet has it. The others are optional: puppet.<name>.svg and an entry in the manifest's profiles, with the actions it
// does seen from there (see docs/PUPPET_PACKAGE.md). view: how it is rigged (as profileView in puppet.js).
export const PROFILES = {
  front: { label: 'Front', view: 'front' }, left: { label: 'Left profile', view: 'side' }, right: { label: 'Right profile', view: 'side' }, back: { label: 'Back', view: 'back' },
  'front-left': { label: 'Front, turned left', view: 'front' }, 'front-right': { label: 'Front, turned right', view: 'front' },
  'back-left': { label: 'Back, turned left', view: 'back' }, 'back-right': { label: 'Back, turned right', view: 'back' },
};
/** The profiles a puppet has, from its manifest: ['front', 'left', …]. */
export const profilesOf = (manifest) => ['front', ...Object.keys(manifest?.profiles || {}).filter((n) => n !== 'front' && PROFILES[n])];
/** What a puppet does seen from one side: { all: true } (every built-in action) and its own list { name: true | { dur, frames… } }. A mirrored profile does what its original does. */
export function actionsOf(manifest, profile = 'front') {
  const all = manifest?.profiles || {}, p = all[profile];
  return p?.actions || (p?.mirror && all[p.mirror]?.actions) || (profile === 'front' ? { all: true } : {});
}
/** The actions a puppet has of its own, in any profile (written in its manifest, not built in): [{ action, dur (s) }]. */
export function ownActions(manifest, builtIn = () => false) {
  const out = new Map();
  for (const n of profilesOf(manifest)) for (const [action, a] of Object.entries(actionsOf(manifest, n))) if (a && typeof a === 'object' && !builtIn(action)) out.set(action.toLowerCase(), { action, dur: (a.dur * (a.loop ? a.times || 2 : 1)) / 1000 });
  return [...out.values()];
}

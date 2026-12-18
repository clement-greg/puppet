// The editor's shared state: the variables that more than one part of the editor changes.
// Any module can read them (an import always sees the current value). An import can't be assigned to, so each has a setter:
// setScene(s), not scene = s. Search for a setter to find everything that changes it.

// ---- The open show ----
export let comp = null; // the composition being edited
export let compositions = null; // every show: [composition], from the server (null until loaded)
export let soundFiles = []; // [{ name, file, url }] from the server
export const setComp = (v) => { comp = v; };
export const setCompositions = (v) => { compositions = v; };
export const setSoundFiles = (v) => { soundFiles = v; };

// ---- Saving (see save / writeShows in app.js) ----
export let saveT = 0; // the timer of the next save
export let saving = Promise.resolve(); // the save in progress: each save waits for the one before
export let saveFailed = false; // did the last save fail?
export const setSaveT = (v) => { saveT = v; };
export const setSaving = (v) => { saving = v; };
export const setSaveFailed = (v) => { saveFailed = v; };

// ---- The page ----
export let dock = null; // the panel layout (see start, at the end)
export const setDock = (v) => { dock = v; };

// ---- The scene editor and the timeline ----
export let scene = null; // the selected scene (in comp.scenes)
export let laneEds = []; // the script editor on screen, the selected puppet's: { lane, ed, el, dispose }
export let activeLane = null; // the lane whose script editor has the focus (one of laneEds)
export let loadingScene = false; // true while a scene is being put into the editor (its edits are not changes)
export let cardT = 0; // the timer that redraws the scene cards
export let selectedTrack = null; // the selected audio track, or null
export const setScene = (v) => { scene = v; };
export const setLaneEds = (v) => { laneEds = v; };
export const setActiveLane = (v) => { activeLane = v; };
export const setLoadingScene = (v) => { loadingScene = v; };
export const setCardT = (v) => { cardT = v; };
export const setSelectedTrack = (v) => { selectedTrack = v; };

// ---- Art on the stage, and the pen tool ----
export let artFiles = []; // [{ name, file, kind: 'image' | 'video', url, w, h }] from the server (w, h: natural size, once known)
export let artListed = false; // did the list come from the server? (an empty one from a server that is away isn't the library)
export let artShown = null; // the scene whose art is on the stage
export let artSel = null; // the selected piece (an id in artShown.art)
export let pen = null; // the pen tool: { mode: 'draw', pts (stage widths), closed, hover, drag } | { mode: 'edit', id, sel (a point's index) } (see penTool)
export const setArtFiles = (v) => { artFiles = v; };
export const setArtListed = (v) => { artListed = v; };
export const setArtShown = (v) => { artShown = v; };
export const setArtSel = (v) => { artSel = v; };
export const setPen = (v) => { pen = v; };

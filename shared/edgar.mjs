// Edgar's manifest. He is built into the page instead of being an installed package: his drawings are the templates in index.html (#puppet-template, and
// #puppet-template-left and -back for his other sides). The editor, the render sheet and the MCP server all read him from here.
// From the front he is his own rig ("edgar": arms and legs that bend); his other sides are cut-out drawings, with the actions listed here (as in any puppet.json).
export const EDGAR = {
  "id": "edgar",
  "name": "Edgar",
  "rig": "edgar",
  "about": "letter puppet",
  "description": "The letter puppet: rubber-hose arms and legs that bend, and a big mouth.",
  "defaults": {
    "scale": 0.7,
    "hue": 0
  },
  "profiles": {
    "left": {
      "actions": {
        "walk": {
          "dur": 1100,
          "loop": true,
          "times": 2,
          "stride": 0.359,
          "frames": [
            { "at": 0, "legNear": { "turn": 25.4, "knee": 9.9, "foot": -5.4 }, "legFar": { "turn": 4.2, "knee": 50.9, "foot": 15.6 }, "armNear": { "a": 54.0, "b": 7.0, "h": 0 }, "armFar": { "a": 110.0, "b": 21.0, "h": 0 }, "root": { "y": 5.0 }, "head": { "y": 0.86, "rot": 0.87 } },
            { "at": 0.05, "legNear": { "turn": 15.4, "knee": -1.7, "foot": -22.2 }, "legFar": { "turn": 4.9, "knee": 53.3, "foot": 5.6 }, "armNear": { "a": 55.3, "b": 7.3, "h": 0 }, "armFar": { "a": 108.5, "b": 20.7, "h": 0 }, "root": { "y": 4.62 }, "head": { "y": 1.0, "rot": 1.19 } },
            { "at": 0.06, "legNear": { "turn": 12.6, "knee": -6.1, "foot": -24.7 }, "legFar": { "turn": 5.0, "knee": 53.4, "foot": 3.1 }, "armNear": { "a": 55.8, "b": 7.5, "h": 0 }, "armFar": { "a": 107.9, "b": 20.5, "h": 0 }, "root": { "y": 4.46 }, "head": { "y": 1.0, "rot": 1.2 } },
            { "at": 0.1, "legNear": { "turn": 17.9, "knee": 15.5, "foot": -2.3 }, "legFar": { "turn": 6.3, "knee": 53.2, "foot": 11.4 }, "armNear": { "a": 59.0, "b": 8.3, "h": 0 }, "armFar": { "a": 104.3, "b": 19.7, "h": 0 }, "root": { "y": 3.62 }, "head": { "y": 0.94, "rot": 1.05 } },
            { "at": 0.12, "legNear": { "turn": 14.8, "knee": 13.0, "foot": -1.8 }, "legFar": { "turn": 11.4, "knee": 59.7, "foot": 28.7 }, "armNear": { "a": 61.0, "b": 8.9, "h": 0 }, "armFar": { "a": 101.9, "b": 19.1, "h": 0 }, "root": { "y": 3.13 }, "head": { "y": 0.86, "rot": 0.87 } },
            { "at": 0.18, "legNear": { "turn": 7.9, "knee": 10.3, "foot": 2.3 }, "legFar": { "turn": 23.2, "knee": 69.4, "foot": 36.7 }, "armNear": { "a": 68.9, "b": 11.0, "h": 0 }, "armFar": { "a": 92.8, "b": 17.0, "h": 0 }, "root": { "y": 1.73 }, "head": { "y": 0.53, "rot": 0.08 } },
            { "at": 0.24, "legNear": { "turn": 2.4, "knee": 10.2, "foot": 7.8 }, "legFar": { "turn": 34.1, "knee": 71.4, "foot": 38.2 }, "armNear": { "a": 78.4, "b": 13.6, "h": 0 }, "armFar": { "a": 81.9, "b": 14.4, "h": 0 }, "root": { "y": 1.02 }, "head": { "y": 0.18, "rot": -0.76 } },
            { "at": 0.26, "legNear": { "turn": 0.8, "knee": 10.6, "foot": 9.9 }, "legFar": { "turn": 37.0, "knee": 70.2, "foot": 37.4 }, "armNear": { "a": 81.9, "b": 14.4, "h": 0 }, "armFar": { "a": 78.4, "b": 13.6, "h": 0 }, "root": { "y": 1.02 }, "head": { "y": 0.1, "rot": -0.97 } },
            { "at": 0.3, "legNear": { "turn": -2.6, "knee": 11.3, "foot": 13.9 }, "legFar": { "turn": 41.2, "knee": 64.9, "foot": 34.5 }, "armNear": { "a": 89.3, "b": 16.2, "h": 0 }, "armFar": { "a": 72.0, "b": 11.8, "h": 0 }, "root": { "y": 1.38 }, "head": { "y": 0.0, "rot": -1.19 } },
            { "at": 0.34, "legNear": { "turn": -5.6, "knee": 12.7, "foot": 17.7 }, "legFar": { "turn": 42.6, "knee": 56.2, "foot": 30.9 }, "armNear": { "a": 96.1, "b": 17.8, "h": 0 }, "armFar": { "a": 66.1, "b": 10.2, "h": 0 }, "root": { "y": 2.15 }, "head": { "y": 0.04, "rot": -1.12 } },
            { "at": 0.36, "legNear": { "turn": -0.2, "knee": 26.7, "foot": 22.1 }, "legFar": { "turn": 42.2, "knee": 50.8, "foot": 29.0 }, "armNear": { "a": 99.1, "b": 18.5, "h": 0 }, "armFar": { "a": 63.4, "b": 9.5, "h": 0 }, "root": { "y": 2.63 }, "head": { "y": 0.1, "rot": -0.97 } },
            { "at": 0.42, "legNear": { "turn": 2.9, "knee": 41.2, "foot": 23.5 }, "legFar": { "turn": 36.9, "knee": 31.3, "foot": 11.4 }, "armNear": { "a": 106.3, "b": 20.1, "h": 0 }, "armFar": { "a": 57.2, "b": 7.9, "h": 0 }, "root": { "y": 4.07 }, "head": { "y": 0.41, "rot": -0.22 } },
            { "at": 0.43, "legNear": { "turn": 3.1, "knee": 42.8, "foot": 23.0 }, "legFar": { "turn": 35.4, "knee": 27.6, "foot": 9.2 }, "armNear": { "a": 107.1, "b": 20.3, "h": 0 }, "armFar": { "a": 56.5, "b": 7.7, "h": 0 }, "root": { "y": 4.27 }, "head": { "y": 0.47, "rot": -0.08 } },
            { "at": 0.5, "legNear": { "turn": 4.2, "knee": 50.9, "foot": 15.6 }, "legFar": { "turn": 25.4, "knee": 9.9, "foot": -5.4 }, "armNear": { "a": 110.0, "b": 21.0, "h": 0 }, "armFar": { "a": 54.0, "b": 7.0, "h": 0 }, "root": { "y": 5.0 }, "head": { "y": 0.86, "rot": 0.87 } },
            { "at": 0.55, "legNear": { "turn": 4.9, "knee": 53.3, "foot": 5.6 }, "legFar": { "turn": 15.4, "knee": -1.7, "foot": -22.2 }, "armNear": { "a": 108.5, "b": 20.7, "h": 0 }, "armFar": { "a": 55.3, "b": 7.3, "h": 0 }, "root": { "y": 4.62 }, "head": { "y": 1.0, "rot": 1.19 } },
            { "at": 0.56, "legNear": { "turn": 5.0, "knee": 53.4, "foot": 3.1 }, "legFar": { "turn": 12.6, "knee": -6.1, "foot": -24.7 }, "armNear": { "a": 107.9, "b": 20.5, "h": 0 }, "armFar": { "a": 55.8, "b": 7.5, "h": 0 }, "root": { "y": 4.46 }, "head": { "y": 1.0, "rot": 1.2 } },
            { "at": 0.6, "legNear": { "turn": 6.3, "knee": 53.2, "foot": 11.4 }, "legFar": { "turn": 17.9, "knee": 15.5, "foot": -2.3 }, "armNear": { "a": 104.3, "b": 19.7, "h": 0 }, "armFar": { "a": 59.0, "b": 8.3, "h": 0 }, "root": { "y": 3.62 }, "head": { "y": 0.94, "rot": 1.05 } },
            { "at": 0.62, "legNear": { "turn": 11.4, "knee": 59.7, "foot": 28.7 }, "legFar": { "turn": 14.8, "knee": 13.0, "foot": -1.8 }, "armNear": { "a": 101.9, "b": 19.1, "h": 0 }, "armFar": { "a": 61.0, "b": 8.9, "h": 0 }, "root": { "y": 3.13 }, "head": { "y": 0.86, "rot": 0.87 } },
            { "at": 0.68, "legNear": { "turn": 23.2, "knee": 69.4, "foot": 36.7 }, "legFar": { "turn": 7.9, "knee": 10.3, "foot": 2.3 }, "armNear": { "a": 92.8, "b": 17.0, "h": 0 }, "armFar": { "a": 68.9, "b": 11.0, "h": 0 }, "root": { "y": 1.73 }, "head": { "y": 0.53, "rot": 0.08 } },
            { "at": 0.74, "legNear": { "turn": 34.1, "knee": 71.4, "foot": 38.2 }, "legFar": { "turn": 2.4, "knee": 10.2, "foot": 7.8 }, "armNear": { "a": 81.9, "b": 14.4, "h": 0 }, "armFar": { "a": 78.4, "b": 13.6, "h": 0 }, "root": { "y": 1.02 }, "head": { "y": 0.18, "rot": -0.76 } },
            { "at": 0.76, "legNear": { "turn": 37.0, "knee": 70.2, "foot": 37.4 }, "legFar": { "turn": 0.8, "knee": 10.6, "foot": 9.9 }, "armNear": { "a": 78.4, "b": 13.6, "h": 0 }, "armFar": { "a": 81.9, "b": 14.4, "h": 0 }, "root": { "y": 1.02 }, "head": { "y": 0.1, "rot": -0.97 } },
            { "at": 0.8, "legNear": { "turn": 41.2, "knee": 64.9, "foot": 34.5 }, "legFar": { "turn": -2.6, "knee": 11.3, "foot": 13.9 }, "armNear": { "a": 72.0, "b": 11.8, "h": 0 }, "armFar": { "a": 89.3, "b": 16.2, "h": 0 }, "root": { "y": 1.38 }, "head": { "y": 0.0, "rot": -1.19 } },
            { "at": 0.84, "legNear": { "turn": 42.6, "knee": 56.2, "foot": 30.9 }, "legFar": { "turn": -5.6, "knee": 12.7, "foot": 17.7 }, "armNear": { "a": 66.1, "b": 10.2, "h": 0 }, "armFar": { "a": 96.1, "b": 17.8, "h": 0 }, "root": { "y": 2.15 }, "head": { "y": 0.04, "rot": -1.12 } },
            { "at": 0.86, "legNear": { "turn": 42.2, "knee": 50.8, "foot": 29.0 }, "legFar": { "turn": -0.2, "knee": 26.7, "foot": 22.1 }, "armNear": { "a": 63.4, "b": 9.5, "h": 0 }, "armFar": { "a": 99.1, "b": 18.5, "h": 0 }, "root": { "y": 2.63 }, "head": { "y": 0.1, "rot": -0.97 } },
            { "at": 0.92, "legNear": { "turn": 36.9, "knee": 31.3, "foot": 11.4 }, "legFar": { "turn": 2.9, "knee": 41.2, "foot": 23.5 }, "armNear": { "a": 57.2, "b": 7.9, "h": 0 }, "armFar": { "a": 106.3, "b": 20.1, "h": 0 }, "root": { "y": 4.07 }, "head": { "y": 0.41, "rot": -0.22 } },
            { "at": 0.93, "legNear": { "turn": 35.4, "knee": 27.6, "foot": 9.2 }, "legFar": { "turn": 3.1, "knee": 42.8, "foot": 23.0 }, "armNear": { "a": 56.5, "b": 7.7, "h": 0 }, "armFar": { "a": 107.1, "b": 20.3, "h": 0 }, "root": { "y": 4.27 }, "head": { "y": 0.47, "rot": -0.08 } }
          ]
        }
      }
    },
    "right": {
      "mirror": "left"
    },
    "back": {
      "actions": {
        "walk": {
          "dur": 1100,
          "loop": true,
          "times": 2,
          "frames": [
            { "at": 0, "legL": { "turn": 0, "knee": 0, "lift": 3, "foot": 0 }, "legR": { "turn": 0, "knee": 16, "lift": 0, "foot": 0 }, "armL": { "a": 131, "b": -49, "h": 0 }, "armR": { "a": 139, "b": -59, "h": 0 }, "root": { "x": 0, "y": 3, "rot": 0 }, "head": { "rot": 0 } },
            { "at": 0.14, "legR": { "turn": 0, "knee": 52, "lift": 2, "foot": 0 } },
            { "at": 0.25, "legL": { "turn": 0, "knee": 0, "lift": 0, "foot": 0 }, "armL": { "a": 135, "b": -54, "h": 0 }, "armR": { "a": 135, "b": -54, "h": 0 }, "root": { "x": -6, "y": 0, "rot": -1.68 }, "head": { "rot": 1.7999999999999998 } },
            { "at": 0.3, "legR": { "turn": 0, "knee": 26.0, "lift": 5, "foot": 0 } },
            { "at": 0.5, "legR": { "turn": 0, "knee": 0, "lift": 3, "foot": 0 }, "legL": { "turn": 0, "knee": 16, "lift": 0, "foot": 0 }, "armL": { "a": 139, "b": -59, "h": 0 }, "armR": { "a": 131, "b": -49, "h": 0 }, "root": { "x": 0, "y": 3, "rot": 0 }, "head": { "rot": 0 } },
            { "at": 0.64, "legL": { "turn": 0, "knee": 52, "lift": 2, "foot": 0 } },
            { "at": 0.75, "legR": { "turn": 0, "knee": 0, "lift": 0, "foot": 0 }, "armL": { "a": 135, "b": -54, "h": 0 }, "armR": { "a": 135, "b": -54, "h": 0 }, "root": { "x": 6, "y": 0, "rot": 1.68 }, "head": { "rot": -1.7999999999999998 } },
            { "at": 0.8, "legL": { "turn": 0, "knee": 26.0, "lift": 5, "foot": 0 } }
          ]
        }
      }
    }
  }
};

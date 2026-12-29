// Where the Loop runs: a straight tunnel along the face of the cross-section, directly below the plaza,
// so the camera reaches it by sinking straight down. Metres: +x north, +z east, the plaza at y = 0, the
// cut face at z = CUT_Z.
export const CUT_Z = 30;
// 5 m across, roomier than the real Loop's 3.66 m so the cars read as comfortably inside it from the
// side; both ends are far out of view.
export const TUNNEL = { y: -14, r: 2.5, z: CUT_Z + 2.65, x0: -56, x1: 56 };
export const ROAD_Y = TUNNEL.y - 1.75;

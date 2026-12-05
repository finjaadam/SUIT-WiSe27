import type {Landmark, NormalizedLandmark} from '@mediapipe/tasks-vision';

const DEPTH_WEIGHT = 0.4;

/** Direction relative to the player's body, does not have to be normalized */
export type Vec = [number, number, number];

// x points to the player's left, y up along the torso, z to the front
export const UP:      Vec = [0, 1, 0];
export const DOWN:    Vec = [0, -1, 0];
export const LEFT:    Vec = [1, 0, 0];
export const RIGHT:   Vec = [-1, 0, 0];
export const FORWARD: Vec = [0, 0, 1];

/** Combines directions, e.g. sum(UP, LEFT) for diagonally up to the left */
export function sum(...vectors: Vec[]): Vec {
    return vectors.reduce((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
}

const LEFT_SHOULDER  = 11;
const RIGHT_SHOULDER = 12;
const LEFT_HIP       = 23;
const RIGHT_HIP      = 24;
const LEFT_KNEE      = 25;
const RIGHT_KNEE     = 26;
const LEFT_ANKLE     = 27;
const RIGHT_ANKLE    = 28;

// Start and end landmark of each bone
export const BONES = {
    leftUpperArm:  [LEFT_SHOULDER, 13],
    leftForearm:   [13, 15],
    rightUpperArm: [RIGHT_SHOULDER, 14],
    rightForearm:  [14, 16],
    leftThigh:     [LEFT_HIP, LEFT_KNEE],
    leftShin:      [LEFT_KNEE, LEFT_ANKLE],
    rightThigh:    [RIGHT_HIP, RIGHT_KNEE],
    rightShin:     [RIGHT_KNEE, RIGHT_ANKLE],
} as const;
export type Bone = keyof typeof BONES;

// Joints whose height a pose can check
export const JOINTS = {
    leftKnee: LEFT_KNEE,
    rightKnee: RIGHT_KNEE,
    leftAnkle: LEFT_ANKLE,
    rightAnkle: RIGHT_ANKLE,
} as const;
export type Joint = keyof typeof JOINTS;

// heights: in torso lengths above the hips, negative is below
export type Pose = {name: string, image: string, bones: Partial<Record<Bone, Vec>>, heights?: Partial<Record<Joint, number>>};

const MAX_ARM_ANGLE = Math.PI / 2; // 90° Toleranz für Arme
const MAX_LEG_ANGLE = Math.PI / 4; // 45° Toleranz für Beine (strenger!)

const LEG_BONES = new Set<Bone>(['leftThigh', 'leftShin', 'rightThigh', 'rightShin']);

const BODY = [...new Set(Object.values(BONES).flat())];

// A joint this far off its height scores 0, in torso lengths
const MAX_HEIGHT_OFF = 1;

// Score from which a pose counts as taken
export const MATCH_SCORE = 0.6;

export function isBodyInFrame(landmarks: NormalizedLandmark[] | undefined): boolean {
    return !!landmarks && BODY.every(i => landmarks[i].x >= 0 && landmarks[i].x <= 1 && landmarks[i].y >= 0 && landmarks[i].y <= 1);
}

const LIMBS: Bone[][] = [
    ['leftUpperArm', 'leftForearm'],   // Linker Arm
    ['rightUpperArm', 'rightForearm'], // Rechter Arm
    ['leftThigh', 'leftShin'],         // Linkes Bein
    ['rightThigh', 'rightShin'],       // Rechtes Bein
];

// How well the player takes the pose, from 0 to 1
export function poseScore(pose: Pose, worldLandmarks: Landmark[] | undefined): number {
    const scores = boneScores(pose, worldLandmarks);
    const limbs = LIMBS
        .map(bones => bones.flatMap(bone => scores[bone] ?? []))
        .filter(values => values.length > 0)
        .map(values => values.reduce((a, b) => a + b) / values.length);
    const joints = Object.keys(JOINTS).flatMap(joint => scores[joint as Joint] ?? []);
    return Math.min(...limbs, ...joints);
}

export type Scores = Partial<Record<Bone | Joint, number>>;

/** Score of every bone and height the pose checks, for the side that fits better */
export function boneScores(pose: Pose, worldLandmarks: Landmark[] | undefined): Scores {
    const asShown  = sideScores(pose, worldLandmarks);
    const mirrored = sideScores(mirror(pose), worldLandmarks);
    return Math.min(...Object.values(mirrored)) > Math.min(...Object.values(asShown)) ? mirrored : asShown;
}

/** Swaps left and right bones, directions and heights */
function mirror(pose: Pose): Pose {
    const bones = Object.fromEntries(Object.entries(pose.bones).map(([bone, [x, y, z]]) => [otherSide(bone), [-x, y, z]]));
    const heights = Object.fromEntries(Object.entries(pose.heights ?? {}).map(([joint, height]) => [otherSide(joint), height]));
    return {...pose, bones, heights};
}

function otherSide(name: string): string {
    return name.startsWith('left') ? name.replace('left', 'right') : name.replace('right', 'left');
}

function sideScores(pose: Pose, worldLandmarks: Landmark[] | undefined): Scores {
    const axes = worldLandmarks && bodyAxes(worldLandmarks);
    const scores: Scores = Object.fromEntries(Object.entries(pose.bones).map(([bone, direction]) => {
        const score = worldLandmarks && axes ? boneScore(worldLandmarks, axes, BONES[bone as Bone], direction) : 0;
        return [bone, score];
    }));
    for (const [joint, height] of Object.entries(pose.heights ?? {})) {
        scores[joint as Joint] = worldLandmarks && axes ? heightScore(worldLandmarks, axes, JOINTS[joint as Joint], height) : 0;
    }
    return scores;
}

type Axes = {left: Vec, up: Vec, forward: Vec};

/**
 * Axes of the player's body. Measuring bones against them instead of the
 * camera axes keeps poses recognizable when the player stands a bit turned or
 * leaning, or when the camera image is mirrored.
 */
function bodyAxes(l: Landmark[]): Axes {
    const left = normalize(sum(between(l[RIGHT_SHOULDER], l[LEFT_SHOULDER]), between(l[RIGHT_HIP], l[LEFT_HIP])));
    const torso = sum(between(l[LEFT_HIP], l[LEFT_SHOULDER]), between(l[RIGHT_HIP], l[RIGHT_SHOULDER]));
    const up = normalize(withoutPart(torso, left));
    // Towards the camera: unlike left and right, depth does not change in a mirrored image
    const forward = normalize(withoutPart(withoutPart([0, 0, -1], left), up));
    return {left, up, forward};
}

function boneScore(
    landmarks: Landmark[],
    axes: Axes,
    boneName: Bone,
    direction: Vec,
): number {
    const [from, to] = BONES[boneName];
    const bone = between(landmarks[from], landmarks[to]);
    const inBody: Vec = [dot(bone, axes.left), dot(bone, axes.up), dot(bone, axes.forward) * DEPTH_WEIGHT];
    const target: Vec = [direction[0], direction[1], direction[2] * DEPTH_WEIGHT];
    
    const maxAngle = LEG_BONES.has(boneName) ? MAX_LEG_ANGLE : MAX_ARM_ANGLE;
    return Math.max(0, 1 - angleBetween(inBody, target) / maxAngle);
}

/**
 * How high a joint is above the middle of the hips. Only uses the height along
 * the torso, because the depth of e.g. a knee lifted forward is estimated too short.
 */
function heightScore(l: Landmark[], axes: Axes, joint: number, height: number): number {
    const aboveHips = (dot(between(l[LEFT_HIP], l[joint]), axes.up) + dot(between(l[RIGHT_HIP], l[joint]), axes.up)) / 2;
    const torsoLength = Math.hypot(...sum(between(l[LEFT_HIP], l[LEFT_SHOULDER]), between(l[RIGHT_HIP], l[RIGHT_SHOULDER]))) / 2;
    return Math.max(0, 1 - Math.abs(aboveHips / torsoLength - height) / MAX_HEIGHT_OFF);
}

function between(a: Landmark, b: Landmark): Vec {
    return [b.x - a.x, b.y - a.y, b.z - a.z];
}

function dot(a: Vec, b: Vec): number {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function normalize(v: Vec): Vec {
    const length = Math.hypot(...v);
    return [v[0] / length, v[1] / length, v[2] / length];
}

/** Removes the part of v that points along the normalized axis */
function withoutPart(v: Vec, axis: Vec): Vec {
    const d = dot(v, axis);
    return [v[0] - d * axis[0], v[1] - d * axis[1], v[2] - d * axis[2]];
}

function angleBetween(a: Vec, b: Vec): number {
    const cos = dot(a, b) / (Math.hypot(...a) * Math.hypot(...b));
    return Math.acos(Math.min(1, Math.max(-1, cos)));
}

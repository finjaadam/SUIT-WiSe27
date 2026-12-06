import {DOWN, FORWARD, LEFT, RIGHT, UP, sum, type Pose} from './poseMatch';

const LEGS_DOWN = {leftThigh: DOWN, leftShin: DOWN, rightThigh: DOWN, rightShin: DOWN};
const LEGS_WIDE = {
    leftThigh: sum(DOWN, DOWN, LEFT), leftShin: sum(DOWN, DOWN, LEFT),
    rightThigh: sum(DOWN, DOWN, RIGHT), rightShin: sum(DOWN, DOWN, RIGHT),
};

const HIP_HEIGHT  = 0;
const KNEE_HEIGHT = -0.85;

// Every pose turns one memory card, so two poses make room for one more pair.
// TODO: Für jedes weitere Frage-Antwort-Paar 2 Posen ergänzen (Definition hier + SVG in public/img/poses)
//       und im Raster Plätze dafür schaffen (grid-template-areas von #pose-cards in index.html, gridArea in main.ts)
export const POSES: Pose[] = [
    {name: 'Arme über dem Kopf', image: 'img/poses/arme-ueber-dem-kopf.svg', bones: {
        leftUpperArm: sum(UP, LEFT), leftForearm: sum(UP, RIGHT),
        rightUpperArm: sum(UP, RIGHT), rightForearm: sum(UP, LEFT),
        ...LEGS_DOWN,
    }},
    {name: 'Stern', image: 'img/poses/stern.svg', bones: {
        leftUpperArm: sum(UP, LEFT), leftForearm: sum(UP, LEFT),
        rightUpperArm: sum(UP, RIGHT), rightForearm: sum(UP, RIGHT),
        ...LEGS_WIDE,
    }},
    {name: 'Diagonale', image: 'img/poses/diagonale.svg', bones: {
        leftUpperArm: sum(UP, LEFT), leftForearm: sum(UP, LEFT),
        rightUpperArm: sum(DOWN, RIGHT), rightForearm: sum(DOWN, RIGHT),
        ...LEGS_DOWN,
    }},
    {name: 'Arme angewinkelt auf einem Bein', image: 'img/poses/arme-angewinkelt-auf-einem-bein.svg', heights: {leftKnee: -0.3}, bones: {
        leftUpperArm: DOWN, leftForearm: sum(RIGHT, RIGHT, RIGHT, UP, FORWARD, FORWARD),
        rightUpperArm: DOWN, rightForearm: sum(LEFT, LEFT, LEFT, UP, FORWARD, FORWARD),
    }},
    {name: 'Heiratsantrag', image: 'img/poses/heiratsantrag.svg', bones: {
        // Thigh of the knee on the floor, shin of the front leg
        leftThigh: DOWN, rightShin: DOWN,
    }, heights: {
        leftAnkle: KNEE_HEIGHT, rightAnkle: KNEE_HEIGHT, rightKnee: HIP_HEIGHT,
    }},
    {name: 'Hände in den Hüften, Beine breit', image: 'img/poses/haende-in-hueften-beine-breit.svg', bones: {
        leftUpperArm: sum(DOWN, LEFT), leftForearm: sum(DOWN, RIGHT),
        rightUpperArm: sum(DOWN, RIGHT), rightForearm: sum(DOWN, LEFT),
        ...LEGS_WIDE,
    }},
    {name: 'Flamingo', image: 'img/poses/flamingo.svg', heights: {leftKnee: -0.3}, bones: {
        leftUpperArm: LEFT, leftForearm: UP,
        rightUpperArm: RIGHT, rightForearm: RIGHT,
        rightThigh: DOWN, rightShin: DOWN,
    }},
    {name: 'Spiderman', image: 'img/poses/spiderman.svg', bones: {
        leftUpperArm: LEFT, leftForearm: UP,
        rightUpperArm: DOWN, rightForearm: DOWN,
        leftThigh: sum(DOWN, LEFT), leftShin: DOWN,
        rightThigh: sum(DOWN, RIGHT), rightShin: sum(DOWN, RIGHT),
    }},
];

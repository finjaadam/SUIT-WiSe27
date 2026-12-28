import * as THREE from 'three';
import * as CANNON from 'cannon-es';

const targetTilt = { pitch: 0, roll: 0 };
// Set by main() once the physics world exists
let resetBallInWorld = () => {};
let onGoalCallback = () => {};
let onTrapCallback = () => {};
let onBallLostCallback = () => {};
let paused = false;

export function resetBall() {
    resetBallInWorld();
}

export function onGoalReached(callback) {
    onGoalCallback = callback;
}

export function onBallLost(callback) {
    onBallLostCallback = callback;
}

export function onTrapReached(callback) {
    onTrapCallback = callback;
}

export function setPaused(value) {
    paused = value;
}

export function setBoardTilt({forward, left}) {
    const MAX_TILT = 0.35;
    targetTilt.pitch = -forward * MAX_TILT;
    targetTilt.roll  = left * MAX_TILT;
}

function main() {
    const canvas = document.querySelector('#base');
    const renderer = new THREE.WebGLRenderer({antialias: true, canvas});

    // Kamera und Szene (Three.js)
    const fov = 60; 
    const aspect = window.innerWidth / window.innerHeight;  
    const near = 0.1;
    const far = 100; 
    const camera = new THREE.PerspectiveCamera(fov, aspect, near, far);
    
    camera.position.set(0, 8, 12);
    camera.lookAt(0, 0, 0);

    const scene = new THREE.Scene();

    // Physik-Welt (cannon-es)
    const world = new CANNON.World({
        gravity: new CANNON.Vec3(0, -18, 0), //Erdanziehung
    });

    // Physik-Materialien (cannon-es)
    const defaultMaterial = new CANNON.Material('default');
    const defaultContactMaterial = new CANNON.ContactMaterial(
        defaultMaterial,
        defaultMaterial,
        {
            friction: 0.7,    // Reibung
            restitution: 0.0, // Elastizität auf 0 gegen Hoppeln
        }
    );
    world.addContactMaterial(defaultContactMaterial);
    world.defaultContactMaterial = defaultContactMaterial;

    // Plattform (Three.js)
    const plateWidth = 15;
    const plateHeight = 0.5;
    const plateDepth = 10;
    const ballRadius = 0.5;
    const holeRadius = 1.1;

    const GOAL_COLOR = 0x22dd44;
    const TRAP_COLOR = 0xff2222;

    const holes = [
        { x:  0.0, z: -2.5, radius: holeRadius },
        { x: -4.2, z:  2.2, radius: holeRadius },
        { x:  4.2, z:  2.2, radius: holeRadius },
    ];
    let goalIndex = 0;

    const plateShape2D = new THREE.Shape();
    plateShape2D.moveTo(-plateWidth / 2, -plateDepth / 2);
    plateShape2D.lineTo( plateWidth / 2, -plateDepth / 2);
    plateShape2D.lineTo( plateWidth / 2,  plateDepth / 2);
    plateShape2D.lineTo(-plateWidth / 2,  plateDepth / 2);
    plateShape2D.closePath();

    holes.forEach(hole => {
        const holePath = new THREE.Path();
        holePath.absarc(hole.x, -hole.z, hole.radius, 0, Math.PI * 2, true);
        plateShape2D.holes.push(holePath);
    });

    const geometry = new THREE.ExtrudeGeometry(plateShape2D, {
        depth: plateHeight,
        bevelEnabled: false,
        curveSegments: 32,
    });
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, -plateHeight / 2, 0);

    const material = new THREE.MeshPhongMaterial({color: 0x44aa88});
    const plate = new THREE.Mesh(geometry, material);
    scene.add(plate);

    let holeTriggered = false;
    let goalHit = false;

    holes.forEach(hole => {
        const ringGeo = new THREE.RingGeometry(hole.radius, hole.radius + 0.2, 32);
        ringGeo.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.set(hole.x, (plateHeight / 2) + 0.01, hole.z);
        plate.add(ring);
        hole.ring = ring;
    });

    function colorRings() {
        holes.forEach((hole, i) => {
            hole.ring.material.color.setHex(i === goalIndex ? GOAL_COLOR : TRAP_COLOR);
        });
    }
    colorRings();

    // Plattform-Body (cannon-es)
    const plateBody = new CANNON.Body({
        type: CANNON.Body.KINEMATIC,
    });

    function addPlateBox(minX, maxX, minZ, maxZ) {
        const w = maxX - minX;
        const d = maxZ - minZ;
        const shape = new CANNON.Box(new CANNON.Vec3(w / 2, plateHeight / 2, d / 2));
        plateBody.addShape(shape, new CANNON.Vec3(minX + w / 2, 0, minZ + d / 2));
    }

    const h = holeRadius * 0.78;
    addPlateBox(-7.5,  7.5, -5.0, -2.5 - h);
    addPlateBox(-7.5, -h,   -2.5 - h, -2.5 + h);
    addPlateBox( h,    7.5, -2.5 - h, -2.5 + h);
    addPlateBox(-7.5,  7.5, -2.5 + h,  2.2 - h);
    addPlateBox(-7.5,      -4.2 - h,  2.2 - h,  2.2 + h);
    addPlateBox(-4.2 + h,   4.2 - h,  2.2 - h,  2.2 + h);
    addPlateBox( 4.2 + h,   7.5,      2.2 - h,  2.2 + h);
    addPlateBox(-7.5,  7.5,  2.2 + h,  5.0);

    world.addBody(plateBody);

    // Ball (Three.js)
    const ballGeometry = new THREE.SphereGeometry(ballRadius, 32, 32);
    const ballMaterial = new THREE.MeshPhongMaterial({color: 0xff5533});
    const ball = new THREE.Mesh(ballGeometry, ballMaterial);
    
    // Ball auf Platte setzen (Three.js)
    ball.position.set(0, (plateHeight / 2) + ballRadius, 1);
    scene.add(ball);

    // Kugel-Body (cannon-es)
    const ballShape = new CANNON.Sphere(ballRadius);
    const ballBody = new CANNON.Body({
        mass: 1,
        shape: ballShape,
        position: new CANNON.Vec3(0, 3, 1), 
        linearDamping: 0.35,
        angularDamping: 0.35,
    });
    world.addBody(ballBody);

    function resetBall() {
        ballBody.position.set(0, 3, 1);
        ballBody.velocity.set(0, 0, 0);
        ballBody.angularVelocity.set(0, 0, 0);
        holeTriggered = false;
        goalHit = false;
        colorRings();
    }
    // Called at the start of each round, which gets a random goal
    resetBallInWorld = () => {
        goalIndex = Math.floor(Math.random() * holes.length);
        resetBall();
    };

    // Licht (Three.js)
    const light = new THREE.DirectionalLight(0xFFFFFF, 2.5);
    light.position.set(5, 10, 7);
    scene.add(light);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.4);
    scene.add(ambientLight);

    const currentTilt = { pitch: 0, roll: 0 };
    const TILT_SMOOTHING_S = 0.04;
    const MAX_TILT_SPEED    = 2.5;
    const MAX_BALL_UP_SPEED = 1.5;

    renderer.setSize(window.innerWidth, window.innerHeight);

    // Render- und Physik-Loop
    const timer = new THREE.Timer();

    function render(timestamp) {
        timer.update(timestamp);
        const deltaTime = Math.min(timer.getDelta(), 0.1); 

        if (!paused) {
            const follow = 1 - Math.exp(-deltaTime / TILT_SMOOTHING_S);
            const step = diff => Math.max(-MAX_TILT_SPEED * deltaTime, Math.min(MAX_TILT_SPEED * deltaTime, diff * follow));
            currentTilt.pitch += step(targetTilt.pitch - currentTilt.pitch);
            currentTilt.roll += step(targetTilt.roll - currentTilt.roll);

            plateBody.quaternion.setFromEuler(currentTilt.pitch, 0, currentTilt.roll);

            world.step(1 / 120, deltaTime, 5);
            ballBody.velocity.y = Math.min(ballBody.velocity.y, MAX_BALL_UP_SPEED);
        }

        plate.position.copy(plateBody.position);
        plate.quaternion.copy(plateBody.quaternion);

        ball.position.copy(ballBody.position);
        ball.quaternion.copy(ballBody.quaternion);

        // Prüfen, sobald der Ball unter die Plattenoberfläche taucht
        const localBallPos = plate.worldToLocal(ball.position.clone());
        if (!holeTriggered && localBallPos.y < -0.1) {
            const hitHole = holes.find(h => {
                const dist = Math.hypot(localBallPos.x - h.x, localBallPos.z - h.z);
                return dist < h.radius;
            });

            if (hitHole) {
                holeTriggered = true;
                if (hitHole === holes[goalIndex]) {
                    goalHit = true;
                    hitHole.ring.material.color.setHex(0xffffff); // Ring blitzt kurz hell auf
                    onGoalCallback();
                } else {
                    onTrapCallback();
                }
            }
        }

        // Ball Reset, through a wrong hole or off the board the goal moves elsewhere
        if (ballBody.position.y < -2) {
            if (!goalHit) {
                // Jump 1 or 2 holes ahead, so the goal never stays at the same hole
                const skip = 1 + Math.floor(Math.random() * (holes.length - 1));
                goalIndex = (goalIndex + skip) % holes.length;
            }
            if (!holeTriggered) onTrapCallback();
            resetBall();
            onBallLostCallback();
        }

        renderer.render(scene, camera);
        requestAnimationFrame(render);
    }
    requestAnimationFrame(render);
}

main();
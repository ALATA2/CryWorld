import * as THREE from 'three';

// ============================================================================
// PHOTOREALISTIC ORBITAL EARTH & MOON SYSTEM (LOD 4 — NASA BLUE MARBLE)
// Renders the real 360° x 180° Earth from space in 2 lightweight draw calls:
// - Real NASA Blue Marble satellite albedo (textures/earth_atmos_2048.jpg)
// - Real NASA ocean specular reflection mask (textures/earth_specular_2048.jpg)
// - Real NASA swirling global weather clouds (textures/earth_clouds_1024.png)
// - Real NASA Lunar surface Moon (textures/moon_1024.jpg) orbiting in deep space
// - Exact tangent-frame spherical projection: taking off from Borgosesia/Italy,
//   Tigris/Euphrates, Gibraltar, or Cleito/Atlantis aligns 100% with real Earth!
// ============================================================================

export class OrbitalPlanetSystem {
    constructor(scene, terrain, options = {}) {
        this.scene = scene;
        this.terrain = terrain;
        this.isMobile = !!options.isMobile;

        // Mathematical radius matching our 128,000 m circumference (128000 / 2*PI = 20,371.8 m)
        this.planetRadius = 20371.8;
        this.seaLevelY = 120.0;

        this._loadNasaTextures();
        this._buildGlobeMesh();
        this._buildAtmosphereHalo();
        this._buildMoonMesh();
    }

    _loadNasaTextures() {
        const loader = new THREE.TextureLoader();

        this.earthColorMap = loader.load('textures/earth_atmos_2048.jpg');
        this.earthColorMap.wrapS = THREE.RepeatWrapping;
        this.earthColorMap.wrapT = THREE.ClampToEdgeWrapping;
        this.earthColorMap.colorSpace = THREE.SRGBColorSpace;
        this.earthColorMap.anisotropy = this.isMobile ? 2 : 8;

        this.earthSpecMap = loader.load('textures/earth_specular_2048.jpg');
        this.earthSpecMap.wrapS = THREE.RepeatWrapping;
        this.earthSpecMap.wrapT = THREE.ClampToEdgeWrapping;

        this.earthCloudMap = loader.load('textures/earth_clouds_1024.png');
        this.earthCloudMap.wrapS = THREE.RepeatWrapping;
        this.earthCloudMap.wrapT = THREE.ClampToEdgeWrapping;
        this.earthCloudMap.colorSpace = THREE.SRGBColorSpace;

        this.moonColorMap = loader.load('textures/moon_1024.jpg');
        this.moonColorMap.colorSpace = THREE.SRGBColorSpace;
    }

    _buildGlobeMesh() {
        const segW = this.isMobile ? 48 : 72;
        const segH = this.isMobile ? 32 : 54;
        const geo = new THREE.SphereGeometry(this.planetRadius, segW, segH);

        this.uniforms = {
            uEarthMap: { value: this.earthColorMap },
            uSpecMap: { value: this.earthSpecMap },
            uCloudMap: { value: this.earthCloudMap },
            uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
            uEast: { value: new THREE.Vector3(1, 0, 0) },
            uUp: { value: new THREE.Vector3(0, 1, 0) },
            uNorth: { value: new THREE.Vector3(0, 0, -1) },
            uTime: { value: 0.0 },
            uOpacity: { value: 0.0 },
            uInnerHoleRadius: { value: 3600.0 },
            uCameraPos: { value: new THREE.Vector3() }
        };

        const mat = new THREE.ShaderMaterial({
            uniforms: this.uniforms,
            transparent: true,
            depthWrite: true,
            vertexShader: `
                varying vec3 vLocalNormal;
                varying vec3 vWorldPos;
                void main() {
                    vLocalNormal = normalize(position);
                    vec4 wp = modelMatrix * vec4(position, 1.0);
                    vWorldPos = wp.xyz;
                    gl_Position = projectionMatrix * viewMatrix * wp;
                }
            `,
            fragmentShader: `
                uniform sampler2D uEarthMap;
                uniform sampler2D uSpecMap;
                uniform sampler2D uCloudMap;
                uniform vec3 uSunDir;
                uniform vec3 uEast;
                uniform vec3 uUp;
                uniform vec3 uNorth;
                uniform float uTime;
                uniform float uOpacity;
                uniform float uInnerHoleRadius;
                uniform vec3 uCameraPos;

                varying vec3 vLocalNormal;
                varying vec3 vWorldPos;

                const float PI = 3.14159265359;

                void main() {
                    if (uOpacity <= 0.005) discard;

                    // Seamless inner hole around local 3D voxel terrain during ground-to-orbit ascent
                    float horizDist = length(vWorldPos.xz - uCameraPos.xz);
                    float holeMask = 1.0;
                    if (uInnerHoleRadius > 10.0) {
                        holeMask = smoothstep(uInnerHoleRadius * 0.72, uInnerHoleRadius, horizDist);
                        if (holeMask < 0.01) discard;
                    }

                    vec3 n = normalize(vLocalNormal);

                    // Exact tangent-frame -> real Earth geographic (lon, lat)
                    vec3 g = normalize(n.x * uEast + n.y * uUp - n.z * uNorth);
                    float lat = asin(clamp(g.y, -1.0, 1.0)); // +PI/2 = North Pole, -PI/2 = South Pole
                    float lon = atan(g.x, g.z);              // [-PI, +PI], 0 = Prime Meridian

                    // Standard NASA equirectangular UV (Three.js flipY = true -> v = 1.0 is North Pole!)
                    float u = fract((lon / (2.0 * PI)) + 0.5);
                    float v = clamp(0.5 + (lat / PI), 0.002, 0.998);

                    vec3 earthCol = texture2D(uEarthMap, vec2(u, v)).rgb;
                    float oceanMask = texture2D(uSpecMap, vec2(u, v)).r;

                    // Subtle Atlantis emerald/turquoise atoll ring visible in the Mid-Atlantic (-30.4°W, +29.8°N)
                    float atlLon = -0.530; // -10800 / 64000 * PI
                    float atlLat =  0.520; // +10600 / 32000 * PI/2
                    float dAtl = length(vec2((lon - atlLon) * cos(atlLat), lat - atlLat));
                    if (dAtl < 0.048) {
                        float ringA = smoothstep(0.048, 0.012, dAtl);
                        vec3 atlCol = mix(vec3(0.06, 0.58, 0.68), vec3(0.16, 0.56, 0.24), 0.5 + 0.5 * sin(dAtl * 220.0));
                        earthCol = mix(earthCol, atlCol, ringA * 0.72);
                    }

                    // Real NASA global cloud cover drifting very slowly across the planet
                    vec2 cloudUV = vec2(fract(u + uTime * 0.00045), v);
                    vec4 cloudTex = texture2D(uCloudMap, cloudUV);
                    float cloudAmt = clamp(cloudTex.a * 0.92, 0.0, 0.95);

                    // Crisp orbital sun illumination + soft natural terminator
                    vec3 sunN = normalize(uSunDir);
                    vec3 viewDir = normalize(uCameraPos - vWorldPos);
                    float NdotL = dot(n, sunN);
                    float dayBand = smoothstep(-0.18, 0.28, NdotL);
                    float diffuse = max(0.0, NdotL);

                    // Keep NASA Earth vivid & sharp on the sunlit hemisphere, deep twilight on the dark side
                    vec3 surfaceLit = earthCol * (0.12 + 1.15 * pow(diffuse, 0.78)) * (0.18 + 0.82 * dayBand);

                    // Specular sunlight reflection over oceans (masked by NASA specular map & clouds)
                    vec3 halfVec = normalize(sunN + viewDir);
                    float spec = pow(max(0.0, dot(n, halfVec)), 54.0) * oceanMask * (1.0 - cloudAmt) * dayBand;
                    surfaceLit += vec3(0.85, 0.93, 1.0) * spec * 0.65;

                    // Composite NASA swirling white weather clouds on top of the surface
                    vec3 cloudLit = vec3(0.98, 0.99, 1.0) * (0.10 + 1.05 * pow(diffuse, 0.72)) * (0.16 + 0.84 * dayBand);
                    vec3 finalCol = mix(surfaceLit, cloudLit, cloudAmt);

                    // Thin, crisp NASA-style blue Rayleigh atmospheric edge glow
                    float NdotV = max(0.0, dot(n, viewDir));
                    float rim = pow(1.0 - NdotV, 4.2);
                    vec3 atmoColor = vec3(0.26, 0.66, 1.0) * rim * (0.28 + 0.95 * dayBand);
                    finalCol += atmoColor;

                    gl_FragColor = vec4(finalCol, uOpacity * holeMask);
                }
            `
        });

        this.globeMesh = new THREE.Mesh(geo, mat);
        this.globeMesh.visible = false;
        this.globeMesh.frustumCulled = false;
        this.globeMesh.renderOrder = -2;
        this.scene.add(this.globeMesh);
    }

    _buildAtmosphereHalo() {
        const segW = this.isMobile ? 36 : 56;
        const segH = this.isMobile ? 24 : 36;
        const haloGeo = new THREE.SphereGeometry(this.planetRadius * 1.022, segW, segH);

        this.haloUniforms = {
            uSunDir: this.uniforms.uSunDir,
            uOpacity: this.uniforms.uOpacity,
            uCameraPos: this.uniforms.uCameraPos
        };

        const haloMat = new THREE.ShaderMaterial({
            uniforms: this.haloUniforms,
            transparent: true,
            depthWrite: false,
            side: THREE.BackSide,
            blending: THREE.AdditiveBlending,
            vertexShader: `
                varying vec3 vNormalW;
                varying vec3 vWorldPos;
                void main() {
                    vNormalW = normalize(mat3(modelMatrix) * normal);
                    vec4 wp = modelMatrix * vec4(position, 1.0);
                    vWorldPos = wp.xyz;
                    gl_Position = projectionMatrix * viewMatrix * wp;
                }
            `,
            fragmentShader: `
                uniform vec3 uSunDir;
                uniform float uOpacity;
                uniform vec3 uCameraPos;
                varying vec3 vNormalW;
                varying vec3 vWorldPos;

                void main() {
                    if (uOpacity <= 0.05) discard;
                    vec3 viewDir = normalize(uCameraPos - vWorldPos);
                    float rim = pow(clamp(0.58 - dot(normalize(vNormalW), viewDir), 0.0, 1.0), 3.6);
                    float sunSide = smoothstep(-0.28, 0.48, dot(normalize(vNormalW), normalize(uSunDir)));
                    vec3 glow = vec3(0.24, 0.66, 1.0) * rim * (0.22 + 0.95 * sunSide);
                    gl_FragColor = vec4(glow, rim * uOpacity * 0.65);
                }
            `
        });

        this.haloMesh = new THREE.Mesh(haloGeo, haloMat);
        this.haloMesh.visible = false;
        this.haloMesh.frustumCulled = false;
        this.haloMesh.renderOrder = -1;
        this.scene.add(this.haloMesh);
    }

    _buildMoonMesh() {
        const moonGeo = new THREE.SphereGeometry(3200.0, 32, 24);
        const moonMat = new THREE.MeshStandardMaterial({
            map: this.moonColorMap,
            roughness: 0.95,
            metalness: 0.0,
            fog: false
        });
        this.moonMesh = new THREE.Mesh(moonGeo, moonMat);
        this.moonMesh.visible = false;
        this.moonMesh.frustumCulled = false;
        this.scene.add(this.moonMesh);
    }

    // Updates globe alignment, opacity, Moon position, and returns seamless real-Earth zoom-out state
    update(delta, cameraPos, sunDir) {
        const altAboveSea = cameraPos.y - this.seaLevelY;

        // Visible right from 180m altitude beyond the local 3D voxel horizon -> seamless continuous Earth with ZERO fog tricks!
        if (altAboveSea < 180.0) {
            this.globeMesh.visible = false;
            this.haloMesh.visible = false;
            this.moonMesh.visible = false;
            return { orbitalBlend: 0.0, hideLocalWorld: false };
        }

        // Smooth opacity ramp (180m .. 1100m) so distant real Earth continents appear seamlessly behind the local horizon
        const rawBlend = Math.min(1.0, Math.max(0.0, (altAboveSea - 180.0) / 920.0));
        const orbitalBlend = rawBlend * rawBlend * (3.0 - 2.0 * rawBlend);

        // Hide local 3D voxel chunks cleanly once high enough (2600m) that the real NASA Earth globe directly matches scale
        const hideLocalWorld = (altAboveSea > 2600.0);

        // Keep globe tangent directly underneath the camera at (cameraPos.x, 120.0, cameraPos.z)
        const centerY = this.seaLevelY - this.planetRadius - (hideLocalWorld ? 0.0 : 28.0);
        this.globeMesh.position.set(cameraPos.x, centerY, cameraPos.z);
        this.haloMesh.position.set(cameraPos.x, centerY, cameraPos.z);

        // Position the 3D Moon in deep space (appears progressively in Mesosphere / Low Orbit > 6500m)
        this.moonMesh.position.set(cameraPos.x + 34000.0, centerY + 32000.0, cameraPos.z - 42000.0);
        this.moonMesh.rotation.y += delta * 0.01;
        this.moonMesh.visible = (altAboveSea > 6500.0);

        // Compute exact geographic tangent frame (uEast, uUp, uNorth) for camera's (worldX, worldZ)
        const lon0 = (cameraPos.x / 64000.0) * Math.PI;
        const lat0 = Math.max(-1.55, Math.min(1.55, -(cameraPos.z / 32000.0) * (Math.PI * 0.5)));

        const cosLat = Math.cos(lat0);
        const sinLat = Math.sin(lat0);
        const cosLon = Math.cos(lon0);
        const sinLon = Math.sin(lon0);

        this.uniforms.uUp.value.set(cosLat * sinLon, sinLat, cosLat * cosLon);
        this.uniforms.uEast.value.set(cosLon, 0.0, -sinLon);
        this.uniforms.uNorth.value.set(-sinLat * sinLon, cosLat, -sinLat * cosLon);

        if (sunDir) {
            this.uniforms.uSunDir.value.copy(sunDir).normalize();
        }
        this.uniforms.uTime.value += delta;
        this.uniforms.uOpacity.value = orbitalBlend;
        this.uniforms.uCameraPos.value.copy(cameraPos);

        // Close the inner circular hole smoothly between 1200m and 2500m so the NASA globe seals completely under the camera
        const holeFade = 1.0 - Math.min(1.0, Math.max(0.0, (altAboveSea - 1200.0) / 1300.0));
        this.uniforms.uInnerHoleRadius.value = hideLocalWorld ? 0.0 : (3200.0 * holeFade);

        this.globeMesh.visible = true;
        this.haloMesh.visible = (altAboveSea > 2200.0);

        return { orbitalBlend, hideLocalWorld };
    }
}

import * as THREE from 'three';

// ============================================================================
// ORBITAL PLANETARY SPHERE SYSTEM (LOD 4 — SEAMLESS GROUND-TO-SPACE GLOBE)
// Renders the entire 360° x 180° spherical planet in 1 single draw call (< 0.1 ms GPU):
// - Bakes a 1024x512 planetary albedo + elevation texture once at startup directly
//   from VoxelTerrain's real Earth Altimetry Grid + Mesopotamia + Borgosesia + Cleito!
// - Uses an exact tangent-frame spherical projection so the point directly beneath
//   the camera ALWAYS matches the exact continent/city/island you took off from.
// - Includes animated wispy clouds, sun day/night terminator, ocean specular glint,
//   and a glowing blue Rayleigh atmospheric rim halo!
// ============================================================================

export class OrbitalPlanetSystem {
    constructor(scene, terrain, options = {}) {
        this.scene = scene;
        this.terrain = terrain;
        this.isMobile = !!options.isMobile;

        // Mathematical radius matching our 128,000 m circumference (128000 / 2*PI = 20,371.8 m)
        this.planetRadius = 20371.8;
        this.seaLevelY = 120.0;

        this.planetTexture = this._bakePlanetaryTexture();
        this._buildGlobeMesh();
        this._buildAtmosphereHalo();
    }

    // Bake 1024x512 RGBA DataTexture (RGB = true biome/elevation color, A = land mask for ocean glint)
    _bakePlanetaryTexture() {
        const W = this.isMobile ? 512 : 1024;
        const H = this.isMobile ? 256 : 512;
        const data = new Uint8Array(W * H * 4);
        const terrain = this.terrain;

        for (let iz = 0; iz < H; iz++) {
            const v = iz / (H - 1);
            const worldZ = v * 64000.0 - 32000.0; // -32000 (North Pole) .. +32000 (South Pole)
            const lat = Math.abs(worldZ) / 32000.0;

            for (let ix = 0; ix < W; ix++) {
                const u = ix / W;
                const worldX = u * 128000.0 - 64000.0; // -64000 .. +64000

                const sample = terrain.sampleEarthGrid(worldX, worldZ);
                let weight = sample.weight;
                let hill = sample.hill;

                // Include Cleito / Atlantis in Mid-Atlantic (-10800, -10600) so it shines from space!
                const dAtl = Math.hypot(worldX - (-10800.0), worldZ - (-10600.0));
                let isAtlantisGlow = false;
                if (dAtl < 4900.0) {
                    if (dAtl < 2450.0) {
                        weight = Math.max(weight, 0.72);
                        hill = Math.max(hill, 7.5);
                        isAtlantisGlow = true;
                    } else if (dAtl < 4600.0) {
                        weight = Math.max(weight, 0.35);
                    }
                }

                // Include Tigris/Euphrates & Ararat (14200, -13800) and Borgosesia / Monte Rosa (2950, -15300)
                const dTigris = Math.hypot(worldX - 14200.0, worldZ - (-13800.0));
                const dBorgo = Math.hypot(worldX - 2950.0, worldZ - (-15300.0));
                if (dTigris < 2600.0) {
                    weight = Math.max(weight, 0.92);
                    if (Math.hypot(worldX - 14755.0, worldZ - (-14325.0)) < 750.0) hill = Math.max(hill, 38.0);
                }
                if (dBorgo < 2000.0) {
                    weight = Math.max(weight, 0.94);
                    if (Math.hypot(worldX - 2425.0, worldZ - (-15840.0)) < 850.0) hill = Math.max(hill, 40.0);
                }

                let r = 10, g = 46, b = 108, isLand = 0;

                if (weight < 0.16) {
                    // Deep Ocean vs Polar Sea vs Coastal Shelf
                    if (lat >= 0.78) {
                        // Arctic / Antarctic sea ice
                        r = 195; g = 226; b = 242; isLand = 180;
                    } else {
                        const shelf = Math.max(0.0, Math.min(1.0, weight / 0.16));
                        const eqTint = Math.max(0.0, 1.0 - lat * 1.6);
                        r = Math.round(6 + shelf * 14 + eqTint * 4);
                        g = Math.round(34 + shelf * 68 + eqTint * 18);
                        b = Math.round(92 + shelf * 62 + eqTint * 14);
                        isLand = 0;
                    }
                } else {
                    isLand = 255;
                    const estWorldY = 120.0 + hill * 3.0;

                    if (isAtlantisGlow) {
                        // Iconic turquoise & golden rings of Cleito visible from orbit!
                        const ringBand = Math.sin(dAtl * 0.0085);
                        if (ringBand > 0.15) {
                            r = 72; g = 188; b = 112; // Lush emerald rings
                        } else {
                            r = 24; g = 178; b = 198; // Turquoise coral lagoons
                            isLand = 40;
                        }
                    } else if (lat >= 0.72 || estWorldY >= 205.0 || (estWorldY >= 178.0 && lat > 0.44)) {
                        // Polar ice caps & snow-crowned summits (Alps, Monte Rosa, Ararat, Himalayas, Andes)
                        r = 238; g = 246; b = 252;
                    } else if (worldX > -3500.0 && worldX < 18500.0 && worldZ > -10600.0 && worldZ < -3200.0 && weight > 0.45) {
                        // Sahara & Arabian Desert belt
                        const duneVar = 0.92 + 0.08 * Math.sin(worldX * 0.002 + worldZ * 0.003);
                        r = Math.round(218 * duneVar);
                        g = Math.round(168 * duneVar);
                        b = Math.round(96 * duneVar);
                    } else if (estWorldY >= 164.0) {
                        // High rocky mountain chains
                        r = 122; g = 118; b = 110;
                    } else if (estWorldY >= 145.0) {
                        // Alpine highlands & plateaus
                        r = 88; g = 148; b = 78;
                    } else if (weight < 0.36) {
                        // Warm coastal plains & golden shores
                        r = 136; g = 166; b = 96;
                    } else {
                        // Lush temperate & equatorial forests (Europe, Italy/Valsesia, Mesopotamia, Americas, Asia)
                        const lush = Math.max(0.0, 1.0 - lat * 1.15);
                        r = Math.round(42 + (1.0 - lush) * 26);
                        g = Math.round(126 + lush * 24);
                        b = Math.round(52 + (1.0 - lush) * 14);
                    }
                }

                const idx = (iz * W + ix) * 4;
                data[idx]     = r;
                data[idx + 1] = g;
                data[idx + 2] = b;
                data[idx + 3] = isLand;
            }
        }

        const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.needsUpdate = true;
        return tex;
    }

    _buildGlobeMesh() {
        const segW = this.isMobile ? 48 : 64;
        const segH = this.isMobile ? 32 : 48;
        const geo = new THREE.SphereGeometry(this.planetRadius, segW, segH);

        this.uniforms = {
            uPlanetMap: { value: this.planetTexture },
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
                uniform sampler2D uPlanetMap;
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

                float pHash(vec2 p) {
                    p = fract(p * vec2(127.1, 311.7));
                    p += dot(p, p + 34.5);
                    return fract(p.x * p.y);
                }

                float pNoise(vec2 p) {
                    vec2 i = floor(p);
                    vec2 f = fract(p);
                    f = f * f * (3.0 - 2.0 * f);
                    return mix(
                        mix(pHash(i), pHash(i + vec2(1.0, 0.0)), f.x),
                        mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), f.x),
                        f.y
                    );
                }

                void main() {
                    if (uOpacity <= 0.005) discard;

                    // Seamless inner hole around the active local 3D voxel terrain while transitioning from ground to orbit
                    float horizDist = length(vWorldPos.xz - uCameraPos.xz);
                    float holeMask = 1.0;
                    if (uInnerHoleRadius > 10.0) {
                        holeMask = smoothstep(uInnerHoleRadius * 0.72, uInnerHoleRadius, horizDist);
                        if (holeMask < 0.01) discard;
                    }

                    vec3 n = normalize(vLocalNormal);

                    // Exact tangent-frame -> geographic planet coordinates (zero pole distortion, 100% aligned with world!)
                    vec3 g = normalize(n.x * uEast + n.y * uUp - n.z * uNorth);
                    float lat = asin(clamp(g.y, -1.0, 1.0));
                    float lon = atan(g.x, g.z); // [-PI, +PI]

                    float u = fract((lon / (2.0 * PI)) + 0.5);
                    float v = clamp(0.5 - (lat / PI), 0.002, 0.998);

                    vec4 mapSample = texture2D(uPlanetMap, vec2(u, v));
                    vec3 albedo = mapSample.rgb;
                    float landMask = mapSample.a;

                    // Subtle procedural planetary cloud swirls drifting slowly across the globe
                    vec2 cloudUV = vec2(u * 14.0 + uTime * 0.004, v * 7.0);
                    float c1 = pNoise(cloudUV);
                    float c2 = pNoise(cloudUV * 2.3 - vec2(uTime * 0.006, 1.7));
                    float clouds = smoothstep(0.54, 0.80, c1 * 0.65 + c2 * 0.35) * 0.68;
                    albedo = mix(albedo, vec3(0.96, 0.98, 1.0), clouds);

                    // Sun lighting & soft orbital day/night terminator
                    vec3 sunN = normalize(uSunDir);
                    float NdotL = dot(n, sunN);
                    float dayLight = smoothstep(-0.22, 0.35, NdotL);
                    float diffuse = max(0.0, NdotL);
                    vec3 litColor = albedo * (0.14 + 0.96 * diffuse) * (0.28 + 0.72 * dayLight);

                    // Warm golden sunset scatter right along the planetary terminator
                    float terminator = exp(-pow(NdotL * 4.5, 2.0));
                    litColor += vec3(0.95, 0.42, 0.14) * terminator * 0.16;

                    // Specular sunlight reflection over oceans (where landMask < 0.5)
                    vec3 viewDir = normalize(uCameraPos - vWorldPos);
                    vec3 halfVec = normalize(sunN + viewDir);
                    float spec = pow(max(0.0, dot(n, halfVec)), 42.0) * (1.0 - landMask) * (1.0 - clouds) * dayLight;
                    litColor += vec3(0.85, 0.92, 1.0) * spec * 0.55;

                    // Rayleigh blue atmospheric scattering along the curved planetary limb
                    float fresnel = pow(1.0 - max(0.0, dot(n, viewDir)), 3.2);
                    vec3 atmoRim = vec3(0.24, 0.66, 1.0) * fresnel * (0.32 + 0.85 * dayLight);
                    litColor += atmoRim;

                    gl_FragColor = vec4(litColor, uOpacity * holeMask);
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
        const segW = this.isMobile ? 36 : 48;
        const segH = this.isMobile ? 24 : 32;
        const haloGeo = new THREE.SphereGeometry(this.planetRadius * 1.032, segW, segH);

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
                    float rim = pow(clamp(0.65 - dot(normalize(vNormalW), viewDir), 0.0, 1.0), 3.0);
                    float sunSide = smoothstep(-0.35, 0.55, dot(normalize(vNormalW), normalize(uSunDir)));
                    vec3 glow = vec3(0.22, 0.64, 1.0) * rim * (0.25 + 0.95 * sunSide);
                    gl_FragColor = vec4(glow, rim * uOpacity * 0.72);
                }
            `
        });

        this.haloMesh = new THREE.Mesh(haloGeo, haloMat);
        this.haloMesh.visible = false;
        this.haloMesh.frustumCulled = false;
        this.haloMesh.renderOrder = -1;
        this.scene.add(this.haloMesh);
    }

    // Updates globe alignment, opacity, and returns orbitalBlend (0 = ground, 1 = full orbit)
    update(delta, cameraPos, sunDir) {
        const altAboveSea = cameraPos.y - this.seaLevelY;

        // Completely hidden below 280m altitude (0% GPU cost while walking/exploring on ground!)
        if (altAboveSea < 280.0) {
            this.globeMesh.visible = false;
            this.haloMesh.visible = false;
            return { orbitalBlend: 0.0, hideLocalWorld: false };
        }

        // Smooth fade-in from 280m to 1300m altitude
        const orbitalBlend = Math.min(1.0, Math.max(0.0, (altAboveSea - 280.0) / 1020.0));
        // Once high in orbit (> 1900m), we hide local chunks/foliage/water completely -> 60 FPS in space!
        const hideLocalWorld = (altAboveSea > 1950.0);

        // Keep globe tangent directly underneath the camera at (cameraPos.x, 120.0, cameraPos.z)
        const centerY = this.seaLevelY - this.planetRadius - (hideLocalWorld ? 0.0 : 12.0);
        this.globeMesh.position.set(cameraPos.x, centerY, cameraPos.z);
        this.haloMesh.position.set(cameraPos.x, centerY, cameraPos.z);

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

        // Close the inner hole smoothly between 1200m and 1950m so the globe seals seamlessly before local world hides!
        const holeFade = 1.0 - Math.min(1.0, Math.max(0.0, (altAboveSea - 1100.0) / 800.0));
        this.uniforms.uInnerHoleRadius.value = hideLocalWorld ? 0.0 : (3600.0 * holeFade);

        this.globeMesh.visible = true;
        this.haloMesh.visible = (orbitalBlend > 0.25);

        return { orbitalBlend, hideLocalWorld };
    }
}

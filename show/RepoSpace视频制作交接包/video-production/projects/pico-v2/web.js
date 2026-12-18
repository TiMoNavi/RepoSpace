      function seededRand(str) {
        let h = 2166136261 >>> 0;
        for (let i = 0; i < str.length; i++) {
          h ^= str.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        return ((h >>> 0) % 10000) / 10000;
      }
          function makeSpiral(cDef, cUnit, axX, Rd) {
            const inc = (cDef.tilt || 0) * 0.9 + (seededRand(cDef.id + 'inc') - 0.5) * 0.5;   // 盘面倾角
            const diskX = axX.clone();
            const diskN = cUnit.clone().applyAxisAngle(axX, inc).normalize();
            const diskZ = new THREE.Vector3().crossVectors(diskX, diskN).normalize();
            const arms = cDef.isGrand ? 3 : 2;
            // 收紧螺距角（约 8°~11°），让旋臂绕核盘旋 1.5~2 圈，形成紧凑的螺旋圆盘
            const pitch = 0.14 + seededRand(cDef.id + 'pitch') * 0.05;
            return {
              arms, b: Math.tan(pitch), phase: seededRand(cDef.id + 'arm') * Math.PI * 2,
              r0: 0.22 * Rd, Rd, diskX, diskZ, diskN,
              // 盘面局部 (r, 臂序, 角度偏移, 盘面高度) → 相对星系中心的世界偏移
              at(r, arm, dTheta, y, out) {
                const th = this.phase + arm * Math.PI * 2 / this.arms + Math.log(Math.max(r, 1e-3) / this.r0) / this.b + (dTheta || 0);
                return (out || new THREE.Vector3())
                  .copy(this.diskX).multiplyScalar(Math.cos(th) * r)
                  .addScaledVector(this.diskZ, Math.sin(th) * r)
                  .addScaledVector(this.diskN, y || 0);
              },
              flat(r, th, y, out) {
                return (out || new THREE.Vector3())
                  .copy(this.diskX).multiplyScalar(Math.cos(th) * r)
                  .addScaledVector(this.diskZ, Math.sin(th) * r)
                  .addScaledVector(this.diskN, y || 0);
              }
            };
          }
          // 顶层星团在旋臂上的位置：轮流分配到各条臂，沿臂由内向外均匀排开
          function armSlot(sp, k, n, seed) {
            const arm = k % sp.arms;
            const onArm = Math.ceil((n - arm) / sp.arms);
            const t = (Math.floor(k / sp.arms) + 0.55) / Math.max(1, onArm);
            // 星团散落在核心周围的紧凑盘面内，跟随收紧后的旋臂
            const r = sp.Rd * (0.20 + 0.40 * t) * (0.90 + seededRand(seed) * 0.20);
            return sp.at(r, arm, (seededRand(seed + 'th') - 0.5) * 0.85, (seededRand(seed + 'y') - 0.5) * sp.Rd * 0.11);
          }
          // 星团的局部轨道平面：贴着球面切平面（进入星团时镜头沿法线看，整圈都朝向镜头、不会沉到球面背后），
import { Component, Suspense, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

/*
 * Live, scroll-driven network globe — fixed behind the whole page.
 *
 * Geometry is built in Blender (apps/web/blender/network_globe.py → public/models/network.glb):
 * 192 anchor empties on a Fibonacci sphere, great-circle links, orbit rings, a wireframe core.
 * Every anchor stands for one registered node (live counts from the coordinator API):
 *   index < online  → bright, pulsing, streams packets to the core
 *   index < total   → registered, dim cyan
 *   otherwise       → empty slot, faint
 *
 * As the visitor scrolls, the globe travels between per-section poses (side, size, brightness),
 * spins with the scroll, and tilts toward the mouse.
 */

const C_ONLINE = new THREE.Color('#7df9ff')
const C_REG = new THREE.Color('#22d3ee').multiplyScalar(0.55)
const C_EMPTY = new THREE.Color('#1e293b')

type Pose = { x: number; y: number; s: number; dim: number }

// one pose per page section (ids in App.tsx). x is in "half-viewport" units: +1 = right edge area.
const POSES: [string, Pose][] = [
  ['top', { x: 0.52, y: 0.02, s: 0.74, dim: 1.0 }],
  ['problem', { x: 0.0, y: 0.0, s: 1.15, dim: 0.4 }],
  ['how', { x: -0.62, y: 0.0, s: 0.6, dim: 0.5 }],
  ['run', { x: 0.0, y: 0.0, s: 1.0, dim: 0.35 }],
  ['science', { x: 0.0, y: 0.0, s: 1.6, dim: 0.3 }],
  ['network', { x: 0.62, y: 0.0, s: 0.62, dim: 0.5 }],
  ['token', { x: 0.6, y: 0.0, s: 0.62, dim: 0.45 }],
  ['roadmap', { x: 0.0, y: 0.18, s: 0.5, dim: 0.4 }],
  ['waitlist', { x: 0.0, y: 0.0, s: 0.85, dim: 0.6 }],
]

const smooth = (t: number) => t * t * (3 - 2 * t)

function scrollPose(mobile: boolean): Pose {
  const mid = window.scrollY + window.innerHeight * 0.5
  const tops: { top: number; pose: Pose }[] = []
  for (const [id, pose] of POSES) {
    const el = document.getElementById(id)
    if (el) tops.push({ top: el.getBoundingClientRect().top + window.scrollY, pose })
  }
  if (tops.length === 0) return POSES[0][1]
  let i = 0
  while (i < tops.length - 1 && mid >= tops[i + 1].top) i++
  const a = tops[i]
  const b = tops[Math.min(i + 1, tops.length - 1)]
  const t = b === a ? 0 : smooth(Math.min(1, Math.max(0, (mid - a.top) / (b.top - a.top))))
  const p = {
    x: a.pose.x + (b.pose.x - a.pose.x) * t,
    y: a.pose.y + (b.pose.y - a.pose.y) * t,
    s: a.pose.s + (b.pose.s - a.pose.s) * t,
    dim: a.pose.dim + (b.pose.dim - a.pose.dim) * t,
  }
  if (mobile) {
    // narrow screens: keep it centred and quieter behind the text
    p.x = 0
    p.s *= 0.8
    p.dim *= 0.45
  }
  return p
}

function basic(color: string, opacity: number) {
  const m = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  })
  m.userData.base = opacity
  return m
}

function Globe({ total, online }: { total: number; online: number }) {
  const gltf = useLoader(GLTFLoader, '/models/network.glb')
  const { viewport, size } = useThree()

  const mats = useMemo(
    () => ({
      links: basic('#22d3ee', 0.32),
      ring_a: basic('#818cf8', 0.55),
      ring_b: basic('#818cf8', 0.35),
      ring_c: basic('#22d3ee', 0.35),
      shell: basic('#818cf8', 0.1),
      core: basic('#c9fbff', 1),
      core_wire: basic('#a5b4fc', 0.9),
      dots: basic('#ffffff', 1),
      halos: basic('#22d3ee', 0.16),
      packets: basic('#e0fdff', 0.9),
    }),
    [],
  )
  const allMats = useMemo(() => Object.values(mats), [mats])

  const { scene, anchors, core } = useMemo(() => {
    const s = gltf.scene.clone(true)
    const named: { name: string; pos: THREE.Vector3 }[] = []
    let core: THREE.Object3D | null = null
    const M = mats as Record<string, THREE.Material>
    s.traverse((o) => {
      if (o.name.startsWith('anchor_')) named.push({ name: o.name, pos: o.position.clone() })
      const mat = M[o.name] ?? M[o.parent?.name ?? '']
      if ((o as THREE.Mesh).isMesh && mat) (o as THREE.Mesh).material = mat
      if (o.name === 'core') core = o
    })
    // Blender shuffled the anchors before naming them, so name order = spread-out order.
    named.sort((a, b) => a.name.localeCompare(b.name))
    return { scene: s, anchors: named.map((a) => a.pos), core: core as THREE.Object3D | null }
  }, [gltf, mats])

  const n = anchors.length
  const nOnline = Math.min(online, n)
  const nReg = Math.min(Math.max(total, online), n)

  const dots = useRef<THREE.InstancedMesh>(null)
  const halos = useRef<THREE.InstancedMesh>(null)
  const packets = useRef<THREE.InstancedMesh>(null)
  const rig = useRef<THREE.Group>(null)
  const tilt = useRef<THREE.Group>(null)
  const spin = useRef<THREE.Group>(null)
  const tmp = useMemo(() => new THREE.Object3D(), [])
  const mouse = useRef({ x: 0, y: 0 })
  const cur = useRef<Pose | null>(null)
  const PACKETS_PER = 2

  useEffect(() => {
    const f = (e: PointerEvent) => {
      mouse.current.x = (e.clientX / window.innerWidth) * 2 - 1
      mouse.current.y = (e.clientY / window.innerHeight) * 2 - 1
    }
    window.addEventListener('pointermove', f, { passive: true })
    return () => window.removeEventListener('pointermove', f)
  }, [])

  useEffect(() => {
    const m = dots.current
    if (!m) return
    anchors.forEach((p, i) => {
      tmp.position.copy(p)
      tmp.scale.setScalar(i < nOnline ? 1.25 : i < nReg ? 0.85 : 0.6)
      tmp.updateMatrix()
      m.setMatrixAt(i, tmp.matrix)
      m.setColorAt(i, i < nOnline ? C_ONLINE : i < nReg ? C_REG : C_EMPTY)
    })
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [anchors, nOnline, nReg, tmp])

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime
    const k = 1 - Math.exp(-dt * 4) // frame-rate independent easing

    // --- scroll-driven pose ---
    const target = scrollPose(size.width < 768)
    const c = (cur.current ??= { ...target })
    c.x += (target.x - c.x) * k
    c.y += (target.y - c.y) * k
    c.s += (target.s - c.s) * k
    c.dim += (target.dim - c.dim) * k
    if (rig.current) {
      rig.current.position.set((c.x * viewport.width) / 2, (c.y * viewport.height) / 2, 0)
      rig.current.scale.setScalar(c.s)
    }
    for (const m of allMats) m.opacity = (m.userData.base as number) * c.dim

    // --- mouse tilt ---
    if (tilt.current) {
      tilt.current.rotation.x += (0.28 + mouse.current.y * 0.25 - tilt.current.rotation.x) * k
      tilt.current.rotation.z += (-0.12 - mouse.current.x * 0.15 - tilt.current.rotation.z) * k
    }

    // --- spin: idle drift + scroll ---
    if (spin.current) spin.current.rotation.y = t * 0.1 + window.scrollY * 0.0012

    if (core) core.scale.setScalar(1 + Math.sin(t * 2.2) * 0.08)

    const h = halos.current
    if (h) {
      for (let i = 0; i < nOnline; i++) {
        const q = 0.5 + 0.5 * Math.sin(t * 2.4 + i * 1.7)
        tmp.position.copy(anchors[i])
        tmp.scale.setScalar(2.2 + q * 2.4)
        tmp.updateMatrix()
        h.setMatrixAt(i, tmp.matrix)
      }
      h.count = nOnline
      h.instanceMatrix.needsUpdate = true
    }

    const pk = packets.current
    if (pk) {
      let ci = 0
      for (let i = 0; i < nOnline; i++) {
        for (let j = 0; j < PACKETS_PER; j++) {
          const u = (t * 0.35 + i * 0.137 + j / PACKETS_PER) % 1
          tmp.position.copy(anchors[i]).multiplyScalar(1 - u)
          tmp.scale.setScalar(0.6 + (1 - u) * 0.6)
          tmp.updateMatrix()
          pk.setMatrixAt(ci++, tmp.matrix)
        }
      }
      pk.count = ci
      pk.instanceMatrix.needsUpdate = true
    }
  })

  return (
    <group ref={rig}>
      <group ref={tilt} rotation={[0.28, 0, -0.12]}>
        <group ref={spin}>
          <primitive object={scene} />
          <instancedMesh ref={dots} args={[undefined, undefined, n]} material={mats.dots}>
            <sphereGeometry args={[0.018, 10, 10]} />
          </instancedMesh>
          <instancedMesh ref={halos} args={[undefined, undefined, n]} material={mats.halos}>
            <sphereGeometry args={[0.018, 12, 12]} />
          </instancedMesh>
          <instancedMesh ref={packets} args={[undefined, undefined, n * PACKETS_PER]} material={mats.packets}>
            <sphereGeometry args={[0.009, 6, 6]} />
          </instancedMesh>
        </group>
      </group>
    </group>
  )
}

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

export default function NetworkGlobe({ total, online }: { total: number; online: number }) {
  return (
    <div className="pointer-events-none fixed inset-0 z-0" aria-hidden="true">
      <Canvas camera={{ position: [0, 0, 4.1], fov: 42 }} dpr={[1, 1.75]} gl={{ antialias: true, alpha: true }}>
        <Boundary>
          <Suspense fallback={null}>
            <Globe total={total} online={online} />
          </Suspense>
        </Boundary>
      </Canvas>
    </div>
  )
}

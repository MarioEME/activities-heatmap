// Spots activities whose type probably doesn't match how they were done (a "Run" at 12 min/km
// is a walk, a "Walk" at 5:30 min/km is a run, a "Ride" at 6 km/h is a walk...). Pure functions:
// the thresholds are constants here so they are easy to tune.
//
// Result: { reasons: [{ code, params, suggest }] } where suggest is a type FAMILY
// ('run' | 'walk' | 'hike' | 'ride' | null), mapped to a real type name by the caller.

export const FAMILY_RE = {
  run: /run|corrida|correr|jog|lauf|carrera|corsa|course à pied/i,
  hike: /hik|trilho|senderismo|randonn|wander|caminata|trekking/i,
  walk: /walk|caminhada|caminhar|marcha|gehen|marche|camminata/i,
  ride: /ride|cycl|bike|bici|ciclismo|btt|rad|v[ée]lo/i,
}
const INDOOR_RE = /virtual|trainer|indoor|treadmill|esteira|tapete|spinning|rolo/i

export const LIMITS = {
  slowRunPace: 10 * 60, // s/km: a "run" slower than this over a short distance is a walk or hike
  slowRunShortKm: 15, //   ...short = below this distance (long ultras can be that slow)
  walkRunPace: 12 * 60, // s/km: any "run" slower than this is a walk, whatever the distance
  fastRunPace: 2.7 * 60, // s/km: a "run" faster than ~22 km/h is a vehicle/bike
  fastWalkPace: 7 * 60, //  s/km: a "walk/hike" faster than this (and long enough) is a run
  fastWalkMinKm: 2,
  slowRideKmh: 8, //       a "ride" slower than this is a walk
  fastRideKmh: 45, //      a "ride" averaging more than this is a vehicle or bad data
  hikeClimbPerKm: 30, //   m of climb per km that makes a slow "run" a hike rather than a walk
}

export function familyOf(type) {
  const s = String(type || '')
  for (const f of ['run', 'hike', 'walk', 'ride']) if (FAMILY_RE[f].test(s)) return f
  return null
}

// a: { type, distanceKm, movingTime, elapsedTime, elevationGain }
export function checkActivity(a) {
  const reasons = []
  const type = String(a.type || '').trim()
  if (!type) return { reasons: [{ code: 'noType', params: {}, suggest: null }] }
  if (INDOOR_RE.test(type)) return { reasons }
  const fam = familyOf(type)
  const km = a.distanceKm
  const sec = a.movingTime || a.elapsedTime
  if (!fam || !(km > 0.3) || !(sec > 120)) return { reasons }
  const pace = sec / km // s/km
  const kmh = 3600 / pace
  const climb = a.elevationGain != null ? a.elevationGain / km : 0
  const paceTxt = `${Math.floor(pace / 60)}:${String(Math.round(pace % 60)).padStart(2, '0')}`

  if (fam === 'run') {
    if (pace >= LIMITS.walkRunPace || (pace >= LIMITS.slowRunPace && km < LIMITS.slowRunShortKm)) {
      reasons.push({ code: 'slowRun', params: { pace: paceTxt, km: km.toFixed(1) }, suggest: climb >= LIMITS.hikeClimbPerKm ? 'hike' : 'walk' })
    } else if (pace < LIMITS.fastRunPace) {
      reasons.push({ code: 'fastRun', params: { kmh: kmh.toFixed(0) }, suggest: 'ride' })
    }
  } else if (fam === 'walk' || fam === 'hike') {
    if (km >= LIMITS.fastWalkMinKm && pace < LIMITS.fastWalkPace) {
      reasons.push({ code: 'fastWalk', params: { pace: paceTxt, km: km.toFixed(1) }, suggest: kmh > 16 ? 'ride' : 'run' })
    }
  } else if (fam === 'ride') {
    if (kmh < LIMITS.slowRideKmh) reasons.push({ code: 'slowRide', params: { kmh: kmh.toFixed(1) }, suggest: climb >= LIMITS.hikeClimbPerKm ? 'hike' : 'walk' })
    else if (kmh > LIMITS.fastRideKmh) reasons.push({ code: 'fastRide', params: { kmh: kmh.toFixed(0) }, suggest: null })
  }
  return { reasons }
}

export const isSuspicious = (a) => checkActivity(a).reasons.length > 0

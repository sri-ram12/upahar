const routeCache = new Map();
const geocodeCache = new Map();
const ROUTE_CACHE_TTL_MS = 25_000;
const GEOCODE_CACHE_TTL_MS = 5 * 60_000;

function roundCoord(val) {
  return Number(Number(val).toFixed(4));
}

function decodeGooglePolyline(encoded) {
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let b;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    points.push([lat / 1e5, lng / 1e5]);
  }
  return points;
}

function formatOsrmStep(step) {
  const type = step.maneuver?.type || "continue";
  const mod = step.maneuver?.modifier ? ` ${step.maneuver.modifier}` : "";
  const road = step.name ? ` onto ${step.name}` : "";
  const instruction =
    type === "arrive"
      ? "Arrive at destination"
      : type === "depart"
      ? `Head${mod}${road}`
      : `${type.charAt(0).toUpperCase() + type.slice(1)}${mod}${road}`;
  return {
    instruction: instruction.trim(),
    roadName: step.name || "",
    distanceMeters: Math.round(step.distance || 0),
    durationSeconds: Math.round(step.duration || 0),
  };
}

async function getDrivingRoute(req, res) {
  try {
    const oLat = Number(req.query.originLat);
    const oLng = Number(req.query.originLng);
    const dLat = Number(req.query.destLat);
    const dLng = Number(req.query.destLng);

    if ([oLat, oLng, dLat, dLng].some((v) => Number.isNaN(v)) || Math.abs(oLat) > 90 || Math.abs(dLat) > 90) {
      return res.status(400).json({ error: "Valid originLat, originLng, destLat, destLng are required" });
    }

    const cacheKey = `${roundCoord(oLat)},${roundCoord(oLng)}->${roundCoord(dLat)},${roundCoord(dLng)}`;
    const cached = routeCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < ROUTE_CACHE_TTL_MS) {
      return res.json({ ...cached.data, cached: true });
    }

    const gmapsKey = (process.env.GOOGLE_MAPS_API_KEY || "").trim();
    if (gmapsKey) {
      try {
        const gUrl = `https://maps.googleapis.com/maps/api/directions/json?origin=${oLat},${oLng}&destination=${dLat},${dLng}&mode=driving&departure_time=now&key=${encodeURIComponent(gmapsKey)}`;
        const gRes = await fetch(gUrl);
        const gData = await gRes.json();
        const route = gData.routes?.[0];
        const leg = route?.legs?.[0];
        if (route && leg) {
          const coords = decodeGooglePolyline(route.overview_polyline.points);
          const steps = (leg.steps || []).slice(0, 12).map((s) => ({
            instruction: String(s.html_instructions || "").replace(/<[^>]+>/g, ""),
            roadName: "",
            distanceMeters: s.distance?.value || 0,
            durationSeconds: s.duration?.value || 0,
          }));
          const payload = {
            provider: "google_directions",
            distanceKm: Math.round(((leg.distance?.value || 0) / 1000) * 100) / 100,
            etaMinutes: Math.max(1, Math.round((leg.duration_in_traffic?.value || leg.duration?.value || 60) / 60)),
            coordinates: coords,
            steps,
          };
          routeCache.set(cacheKey, { ts: Date.now(), data: payload });
          return res.json(payload);
        }
      } catch {
        // Fallback to OSRM below
      }
    }

    // OSRM Road Routing with turn-by-turn steps
    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson&steps=true`;
    const oRes = await fetch(osrmUrl);
    const oData = await oRes.json();
    const osrmRoute = oData.routes?.[0];

    if (osrmRoute?.geometry?.coordinates) {
      const coordinates = osrmRoute.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      const rawSteps = osrmRoute.legs?.[0]?.steps || [];
      const steps = rawSteps.slice(0, 15).map(formatOsrmStep);
      const payload = {
        provider: "osrm",
        distanceKm: Math.round(((osrmRoute.distance || 0) / 1000) * 100) / 100,
        etaMinutes: Math.max(1, Math.round((osrmRoute.duration || 60) / 60)),
        coordinates,
        steps,
      };
      routeCache.set(cacheKey, { ts: Date.now(), data: payload });
      return res.json(payload);
    }

    return res.status(502).json({ error: "Road routing temporarily unavailable" });
  } catch (error) {
    console.error("Routing error:", error);
    return res.status(500).json({ error: "Failed to calculate road route" });
  }
}

async function geocodeAddress(req, res) {
  try {
    const { q, lat, lng } = req.query;
    const cacheKey = q ? `q:${String(q).trim().toLowerCase()}` : `rev:${roundCoord(lat)},${roundCoord(lng)}`;
    const cached = geocodeCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < GEOCODE_CACHE_TTL_MS) {
      return res.json({ ...cached.data, cached: true });
    }

    const gmapsKey = (process.env.GOOGLE_MAPS_API_KEY || "").trim();

    if (q && String(q).trim()) {
      const query = String(q).trim();
      if (gmapsKey) {
        const gUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&region=in&key=${encodeURIComponent(gmapsKey)}`;
        const gRes = await fetch(gUrl);
        const gData = await gRes.json();
        const results = (gData.results || []).slice(0, 5).map((r) => ({
          displayName: r.formatted_address,
          lat: r.geometry.location.lat,
          lng: r.geometry.location.lng,
        }));
        const payload = { provider: "google", results };
        geocodeCache.set(cacheKey, { ts: Date.now(), data: payload });
        return res.json(payload);
      }

      const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=in&q=${encodeURIComponent(query)}`;
      const nRes = await fetch(nomUrl, { headers: { "User-Agent": "UPAHAR-Food-Delivery/1.0" } });
      const nData = await nRes.json();
      const results = (Array.isArray(nData) ? nData : []).map((r) => ({
        displayName: r.display_name,
        lat: Number(r.lat),
        lng: Number(r.lon),
      }));
      const payload = { provider: "nominatim", results };
      geocodeCache.set(cacheKey, { ts: Date.now(), data: payload });
      return res.json(payload);
    }

    const rLat = Number(lat);
    const rLng = Number(lng);
    if (Number.isNaN(rLat) || Number.isNaN(rLng)) {
      return res.status(400).json({ error: "Provide ?q=search or ?lat=...&lng=..." });
    }

    if (gmapsKey) {
      const gUrl = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${rLat},${rLng}&key=${encodeURIComponent(gmapsKey)}`;
      const gRes = await fetch(gUrl);
      const gData = await gRes.json();
      const address = gData.results?.[0]?.formatted_address || "";
      const payload = { provider: "google", address, lat: rLat, lng: rLng };
      geocodeCache.set(cacheKey, { ts: Date.now(), data: payload });
      return res.json(payload);
    }

    const nomRevUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${rLat}&lon=${rLng}`;
    const nRes = await fetch(nomRevUrl, { headers: { "User-Agent": "UPAHAR-Food-Delivery/1.0" } });
    const nData = await nRes.json();
    const payload = {
      provider: "nominatim",
      address: nData?.display_name || "",
      lat: rLat,
      lng: rLng,
    };
    geocodeCache.set(cacheKey, { ts: Date.now(), data: payload });
    return res.json(payload);
  } catch (error) {
    console.error("Geocode error:", error);
    return res.status(500).json({ error: "Geocoding failed" });
  }
}

module.exports = {
  getDrivingRoute,
  geocodeAddress,
};

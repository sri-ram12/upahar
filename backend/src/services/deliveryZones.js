const UPAHAR_COORDINATES = {
  lat: 17.9254,
  lng: 83.4246,
  address: "1-1, Sangivalasa, ANITS College Road, beside SBI, Tagarapuvalasa",
};

const MAX_DELIVERY_RADIUS_KM = 7.0;

function deg2rad(deg) {
  return deg * (Math.PI / 180);
}

function calculateDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = deg2rad(lat2 - lat1);
  const dLon = deg2rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(deg2rad(lat1)) *
      Math.cos(deg2rad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const distance = R * c;
  return Math.round(distance * 10) / 10;
}

function getDeliveryFee(distanceKm, subtotal, config = {}) {
  const maxRadius = config?.maxRadiusKm ?? MAX_DELIVERY_RADIUS_KM;

  if (distanceKm > maxRadius) {
    return {
      fee: 0,
      isFree: false,
      isEligible: false,
      freeThreshold: config?.freeAbove ?? 199,
      reason: `Location is ${distanceKm}km away. We deliver within ${maxRadius}km of Tagarapuvalasa.`,
    };
  }

  let baseFee = config?.baseFee ?? 25;
  let freeThreshold = config?.freeAbove ?? 199;

  if (config?.baseFee === undefined) {
    if (distanceKm <= 1.5) {
      baseFee = 15;
      freeThreshold = config?.freeAbove ?? 149;
    } else if (distanceKm <= 3.5) {
      baseFee = 25;
      freeThreshold = config?.freeAbove ?? 199;
    } else {
      baseFee = 35;
      freeThreshold = config?.freeAbove ?? 249;
    }
  } else {
    if (distanceKm <= 1.5) {
      baseFee = Math.max(10, Math.round(config.baseFee * 0.6));
    } else if (distanceKm > 3.5) {
      baseFee = Math.round(config.baseFee * 1.4);
    }
  }

  if (subtotal >= freeThreshold) {
    return { fee: 0, isFree: true, isEligible: true, freeThreshold };
  }

  return { fee: baseFee, isFree: false, isEligible: true, freeThreshold };
}

module.exports = {
  UPAHAR_COORDINATES,
  MAX_DELIVERY_RADIUS_KM,
  calculateDistanceKm,
  getDeliveryFee,
};

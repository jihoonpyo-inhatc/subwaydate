const express = require('express');
const db = require('./db');
require('dotenv').config();

const app = express();
app.set('view engine', 'ejs');
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

const HUB_LOCAL_URL = 'https://naverapihub.apigw.ntruss.com/search/v1/local';

function calcDistanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = deg => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function parseNaverMapCoords(mapx, mapy) {
  const x = Number(mapx);
  const y = Number(mapy);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x === 0 || y === 0) return null;

  if (x > 1e6 && y > 1e5) {
    const lng = x / 1e7;
    const lat = y / 1e7;
    if (lat >= 33 && lat <= 43 && lng >= 124 && lng <= 132) return { lat, lng };
  }
  if (x >= 124 && x <= 132 && y >= 33 && y <= 43) {
    return { lat: y, lng: x };
  }
  return null;
}

async function fetchNaverHubLocal(query) {
  const keyId = process.env.NAVER_HUB_KEY_ID || '';
  const keySecret = process.env.NAVER_HUB_KEY_SECRET || '';
  if (!keyId || !keySecret) return [];

  const targetUrl = `${HUB_LOCAL_URL}?query=${encodeURIComponent(query)}&display=5&sort=comment`;

  try {
    const res = await fetch(targetUrl, {
      headers: {
        'X-NCP-APIGW-API-KEY-ID': keyId,
        'X-NCP-APIGW-API-KEY': keySecret
      }
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.items) ? data.items : [];
  } catch (err) {
    return [];
  }
}

app.get('/', async (req, res) => {
  try {
    const [stations] = await db.query('SELECT * FROM stations ORDER BY id ASC');
    if (stations.length === 0) return res.send('stations 데이터가 없습니다.');

    const stationId = Number(req.query.station_id) || stations[0].id;
    const currentStation = stations.find(s => s.id === stationId) || stations[0];

    res.render('index', {
      stations,
      currentStation,
      myPlaces: [],
      totalSpins: 0,
      naverMapKeyId: process.env.NAVER_MAP_CLIENT_ID || '0yy29o1umf'
    });
  } catch (err) {
    console.error(err);
    res.status(500).send('메인 페이지 로딩 오류');
  }
});

app.get('/random-station', async (req, res) => {
  try {
    const [rows] = await db.query('SELECT id FROM stations ORDER BY RAND() LIMIT 1');
    const pickedId = rows[0].id;
    await db.query(
      'INSERT INTO spin_logs (station_id, spin_type, category, food_type) VALUES (?, ?, ?, ?)',
      [pickedId, 'STATION', '', '']
    );
    res.redirect(`/?station_id=${pickedId}`);
  } catch (err) {
    console.error(err);
    res.status(500).send('랜덤 역 추첨 오류');
  }
});

app.get('/api/search-places', async (req, res) => {
  try {
    const stationId = Number(req.query.station_id);
    const category = req.query.category || '점심';
    const noFoodCategory = category === '카페' || category === '술집';
    const foodType = noFoodCategory ? category : (req.query.food_type || '전체');
    const spinType = req.query.spin_type || 'SEARCH';

    const [rows] = await db.query('SELECT * FROM stations WHERE id = ?', [stationId]);
    if (rows.length === 0) return res.status(404).json({ error: '역을 찾을 수 없습니다.' });
    const station = rows[0];
    const radiusLimit = Number(station.radius_m) || 1000;

    await db.query(
      'INSERT INTO spin_logs (station_id, spin_type, category, food_type) VALUES (?, ?, ?, ?)',
      [station.id, spinType, category, foodType]
    );

    const stationBaseName = station.station_name.replace(/역$/, '');
    const areaKeywords = station.area_tags
      .split('·')
      .map(s => s.trim())
      .filter(Boolean)
      .slice(0, 2);

    const queries = [];
    if (category === '카페') {
      queries.push(`${station.station_name} 카페`, `${stationBaseName} 카페`);
      areaKeywords.forEach(k => queries.push(`${k} 카페`));
    } else if (category === '술집') {
      queries.push(`${station.station_name} 술집`, `${stationBaseName} 술집`);
      areaKeywords.forEach(k => queries.push(`${k} 술집`));
    } else if (foodType === '전체') {
      queries.push(
        `${stationBaseName} 한식`,
        `${stationBaseName} 양식`,
        `${stationBaseName} 일식`,
        `${stationBaseName} 중식`,
        `${station.station_name} 맛집`
      );
      areaKeywords.forEach(k => queries.push(`${k} 맛집`));
    } else {
      queries.push(`${station.station_name} ${foodType}`, `${stationBaseName} ${foodType}`);
      areaKeywords.forEach(k => queries.push(`${k} ${foodType}`));
    }

    const rawGroups = await Promise.all(queries.map(q => fetchNaverHubLocal(q)));
    const seen = new Set();
    const places = [];

    for (const items of rawGroups) {
      for (const item of items) {
        const cleanName = (item.title || '').replace(/<[^>]*>/g, '').trim();
        const addr = (item.roadAddress || item.address || '').trim();
        if (!cleanName || !addr) continue;

        const key = `${cleanName}__${addr}`;
        if (seen.has(key)) continue;

        const coords = parseNaverMapCoords(item.mapx, item.mapy);
        if (!coords) continue;

        const distance_m = calcDistanceMeters(
          Number(station.lat),
          Number(station.lng),
          coords.lat,
          coords.lng
        );

        if (distance_m <= radiusLimit) {
          seen.add(key);
          const subCat = (item.category || '').split('>').pop().trim();
          places.push({
            category,
            food_type: foodType === '전체' ? (subCat || '전체') : foodType,
            place_name: cleanName,
            road_address: addr,
            distance_m,
            lat: coords.lat,
            lng: coords.lng,
            naver_url: `https://map.naver.com/p/search/${encodeURIComponent(cleanName)}`
          });
        }
      }
    }

    places.sort((a, b) => a.distance_m - b.distance_m);
    res.json({ places, radius_m: radiusLimit });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '가게 검색 중 서버 오류 발생' });
  }
});

app.post('/select-place', async (req, res) => {
  try {
    const { station_id, category, food_type, place_name, road_address, distance_m, lat, lng, naver_url } = req.body;
    const [result] = await db.query(
      `INSERT INTO picked_places
       (station_id, category, food_type, place_name, road_address, distance_m, lat, lng, naver_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [station_id, category, food_type, place_name, road_address, distance_m, lat, lng, naver_url]
    );
    res.json({ ok: true, id: result.insertId });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '가게 저장 오류' });
  }
});

app.post('/share-place', async (req, res) => {
  try {
    const { place_id } = req.body;
    if (place_id) {
      await db.query('UPDATE picked_places SET shared_count = shared_count + 1 WHERE id = ?', [Number(place_id)]);
    }
    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: '공유 카운트 반영 오류' });
  }
});

app.post('/delete-place/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    const stationId = Number(req.body.station_id) || 1;
    await db.query('DELETE FROM picked_places WHERE id = ?', [id]);
    res.redirect(`/?station_id=${stationId}`);
  } catch (err) {
    console.error(err);
    res.status(500).send('가게 삭제 오류');
  }
});

app.listen(3000, '0.0.0.0', () => {
  console.log('서버 실행 중: http://13.209.41.103:3000');
});

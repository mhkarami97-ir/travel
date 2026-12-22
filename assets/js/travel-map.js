(function () {
  'use strict';

  var EMPTY = [];

  var app = document.getElementById('travel-map-app');
  if (!app) return;

  var dataEl = document.getElementById('travel-map-data');
  var mapEl = document.getElementById('travel-map');
  var searchInput = document.getElementById('travel-map-search-input');
  var resetButton = document.getElementById('travel-map-reset');
  var tagsEl = document.getElementById('travel-map-tags');
  var tagsToggle = document.getElementById('travel-map-tags-toggle');
  var statusEl = document.getElementById('travel-map-status');
  var resultsEl = document.getElementById('travel-map-results');
  var emptyEl = document.getElementById('travel-map-empty');

  var points = EMPTY;
  try {
    var parsed = JSON.parse((dataEl && dataEl.textContent) || '[]');
    if (Array.isArray(parsed)) points = parsed;
  } catch (error) {
    setStatus('خطا در بارگذاری داده‌های نقشه.');
    return;
  }

  if (!points.length) {
    setStatus('هنوز سفرنامه‌ای برای نمایش روی نقشه ثبت نشده است.');
    if (emptyEl) emptyEl.hidden = false;
    return;
  }

  if (typeof window.L === 'undefined') {
    setStatus('کتابخانه نقشه بارگذاری نشد. لطفاً صفحه را دوباره باز کنید.');
    return;
  }

  var L = window.L;
  var INVISIBLE_CHARS = /[\u200c\u200d\u200e\u200f]/g;
  var TOP_TAG_LIMIT = 12;
  var DEFAULT_IRAN_BOUNDS = L.latLngBounds([24.4, 43.3], [40.2, 63.9]);
  var state = {
    query: '',
    activeTag: null,
    showAllTags: false
  };

  function normalize(value) {
    return String(value == null ? '' : value)
      .replace(/[يى]/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[ةۀ]/g, 'ه')
      .replace(INVISIBLE_CHARS, ' ')
      .replace(/[_\-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function compact(value) {
    return normalize(value).replace(/\s+/g, '');
  }

  function tagKey(value) {
    return compact(value);
  }

  function formatCount(value) {
    try {
      return value.toLocaleString('fa-IR');
    } catch (error) {
      return String(value);
    }
  }

  function formatDate(value) {
    if (!value) return '';
    try {
      var parts = String(value).split('-').map(Number);
      var date = new Date(parts[0], parts[1] - 1, parts[2]);
      if (isNaN(date.getTime())) return value;
      return new Intl.DateTimeFormat('fa-IR', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      }).format(date);
    } catch (error) {
      return value;
    }
  }

  function setStatus(message) {
    if (statusEl) statusEl.textContent = message;
  }

  // Build the tag vocabulary from both `tags` and `categories`, merging spelling
  // variants such as «شهر_گردی» and «شهرگردی» under one canonical key.
  var tagMap = new Map();
  points.forEach(function (point) {
    point.tagKeys = new Set();
    var rawLabels = (point.tags || []).concat(point.categories || []);
    rawLabels.forEach(function (raw) {
      var key = tagKey(raw);
      if (!key) return;
      point.tagKeys.add(key);
      var entry = tagMap.get(key);
      if (!entry) {
        entry = { key: key, count: 0, labels: new Map() };
        tagMap.set(key, entry);
      }
      var label = normalize(raw);
      entry.labels.set(label, (entry.labels.get(label) || 0) + 1);
    });
  });

  points.forEach(function (point) {
    point.tagKeys.forEach(function (key) {
      var entry = tagMap.get(key);
      if (entry) entry.count += 1;
    });
  });

  var tags = Array.from(tagMap.values())
    .map(function (entry) {
      var label = entry.key;
      var best = -1;
      entry.labels.forEach(function (frequency, text) {
        if (frequency > best || (frequency === best && text.length < label.length)) {
          best = frequency;
          label = text;
        }
      });
      return { key: entry.key, label: label, count: entry.count };
    })
    .sort(function (a, b) {
      return b.count - a.count || a.label.localeCompare(b.label, 'fa');
    });

  var labelByKey = new Map();
  tags.forEach(function (tag) {
    labelByKey.set(tag.key, tag.label);
  });

  points.forEach(function (point) {
    point._tagLabels = Array.from(point.tagKeys).map(function (key) {
      return labelByKey.get(key) || key;
    });
    point._dateLabel = formatDate(point.date);
    point._search = compact(
      [
        point.title,
        point.description,
        point.date,
        (point.tags || []).join(' '),
        (point.categories || []).join(' '),
        point._tagLabels.join(' ')
      ].join(' ')
    );
  });

  // --- Tag chips -----------------------------------------------------------

  var chipButtons = [];
  if (tagsEl) {
    tags.forEach(function (tag, index) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'travel-map-chip';
      button.dataset.tagKey = tag.key;
      button.setAttribute('aria-pressed', 'false');

      var label = document.createElement('span');
      label.textContent = tag.label;
      button.appendChild(label);

      var count = document.createElement('span');
      count.className = 'travel-map-chip-count';
      count.textContent = formatCount(tag.count);
      button.appendChild(count);

      button.addEventListener('click', function () {
        state.activeTag = state.activeTag === tag.key ? null : tag.key;
        update();
      });

      tagsEl.appendChild(button);
      chipButtons.push({ button: button, tag: tag, index: index });
    });
  }

  if (tagsToggle) {
    if (tags.length <= TOP_TAG_LIMIT) {
      tagsToggle.hidden = true;
    } else {
      tagsToggle.hidden = false;
      tagsToggle.addEventListener('click', function () {
        state.showAllTags = !state.showAllTags;
        updateChipVisibility();
      });
    }
  }

  function updateChipVisibility() {
    var extraActive = false;
    chipButtons.forEach(function (entry) {
      var isExtra = entry.index >= TOP_TAG_LIMIT;
      var active = state.activeTag === entry.tag.key;
      if (isExtra && active) extraActive = true;
      entry.button.hidden = isExtra && !state.showAllTags && !active;
      entry.button.classList.toggle('is-active', active);
      entry.button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    if (tagsToggle) {
      var expanded = state.showAllTags || extraActive;
      tagsToggle.textContent = expanded ? 'برچسب‌های کمتر' : 'همه برچسب‌ها (' + formatCount(tags.length) + ')';
      tagsToggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    }
  }

  // --- Map -----------------------------------------------------------------

  var map = L.map(mapEl, {
    zoomControl: false,
    attributionControl: true,
    minZoom: 4,
    maxZoom: 13,
    zoomSnap: 0.25,
    maxBounds: DEFAULT_IRAN_BOUNDS.pad(0.3),
    maxBoundsViscosity: 1.0
  });

  L.control.zoom({ position: 'topleft' }).addTo(map);

  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors'
  }).addTo(map);

  var iranBounds = DEFAULT_IRAN_BOUNDS;

  function fitIran(animate) {
    map.fitBounds(iranBounds, { padding: [8, 8], animate: animate !== false });
  }

  fitIran(false);
  map.setMaxBounds(iranBounds.pad(0.3));

  var clusterGroup = L.markerClusterGroup({
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: true,
    disableClusteringAtZoom: 12,
    maxClusterRadius: 48,
    removeOutsideVisibleBounds: true,
    iconCreateFunction: clusterIcon
  });
  map.addLayer(clusterGroup);

  function markerIcon() {
    return L.divIcon({
      className: 'travel-map-marker',
      html: '<span class="travel-map-pin" aria-hidden="true"></span>',
      iconSize: [30, 38],
      iconAnchor: [15, 36]
    });
  }

  function createMarker(point) {
    var marker = L.marker([point.lat, point.lng], {
      icon: markerIcon(),
      title: point.title,
      keyboard: true,
      riseOnHover: true
    });

    marker.on('click', function () {
      window.location.assign(point.url);
    });

    marker.on('add', function () {
      var el = marker.getElement();
      if (!el) return;
      el.setAttribute('role', 'link');
      el.setAttribute('aria-label', point.title + ' — باز کردن سفرنامه');
    });

    return marker;
  }

  function clusterIcon(cluster) {
    var count = cluster.getChildCount();
    var size = count >= 50 ? 54 : count >= 15 ? 48 : 42;
    return L.divIcon({
      className: 'travel-map-cluster',
      html: '<span class="travel-map-cluster-inner" aria-hidden="true">' + formatCount(count) + '</span>',
      iconSize: [size, size]
    });
  }

  var mapNoticeShown = false;
  function showMapNotice(message) {
    if (mapNoticeShown) return;
    mapNoticeShown = true;
    var notice = L.DomUtil.create('div', 'travel-map-map-notice', mapEl);
    notice.setAttribute('role', 'alert');
    notice.textContent = message;
    L.DomEvent.disableClickPropagation(notice);
  }

  // The dark world polygon is drawn above the tile layer, with every Iran
  // exterior ring punched out as a hole, so only Iran stays visible.
  function drawIranMask(geojson) {
    var exteriorRings = [];
    var features = (geojson && geojson.features) || [];
    features.forEach(function (feature) {
      var geometry = feature && feature.geometry;
      if (!geometry) return;
      if (geometry.type === 'Polygon') {
        exteriorRings.push(geometry.coordinates[0]);
      } else if (geometry.type === 'MultiPolygon') {
        geometry.coordinates.forEach(function (polygon) {
          exteriorRings.push(polygon[0]);
        });
      }
    });

    var holes = exteriorRings
      .filter(function (ring) {
        return Array.isArray(ring) && ring.length >= 3;
      })
      .map(function (ring) {
        return ring.map(function (pair) {
          return [pair[1], pair[0]];
        });
      });

    if (!holes.length) return;

    var world = [
      [-85, -180],
      [-85, 180],
      [85, 180],
      [85, -180]
    ];

    L.polygon([world].concat(holes), {
      pane: 'overlayPane',
      stroke: false,
      fill: true,
      fillColor: '#070d19',
      fillOpacity: 1,
      fillRule: 'evenodd',
      interactive: false,
      className: 'travel-map-mask'
    }).addTo(map);

    holes.forEach(function (ring) {
      L.polygon(ring, {
        pane: 'overlayPane',
        stroke: true,
        color: '#5eead4',
        weight: 2,
        opacity: 0.9,
        fill: false,
        interactive: false,
        className: 'travel-map-outline'
      }).addTo(map);
    });

    var bounds = L.latLngBounds(holes.flat());
    if (bounds.isValid()) {
      iranBounds = bounds;
      map.setMaxBounds(bounds.pad(0.3));
      if (!isFiltering()) fitIran(false);
    }
  }

  var geojsonUrl = mapEl.getAttribute('data-geojson-url');
  if (geojsonUrl && window.fetch) {
    window
      .fetch(geojsonUrl, { credentials: 'same-origin' })
      .then(function (response) {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .then(drawIranMask)
      .catch(function () {
        showMapNotice('مرز نقشه ایران بارگذاری نشد؛ نشانگرها نمایش داده می‌شوند.');
      });
  } else {
    showMapNotice('مرز نقشه ایران بارگذاری نشد؛ نشانگرها نمایش داده می‌شوند.');
  }

  // --- Filtering and results ----------------------------------------------

  function isFiltering() {
    return Boolean(state.activeTag) || compact(state.query).length > 0;
  }

  function queryTokens() {
    return normalize(state.query)
      .split(' ')
      .map(function (token) {
        return token.replace(/\s+/g, '');
      })
      .filter(Boolean);
  }

  function filteredPoints() {
    var tokens = queryTokens();
    var activeTag = state.activeTag;
    return points.filter(function (point) {
      if (activeTag && !point.tagKeys.has(activeTag)) return false;
      for (var i = 0; i < tokens.length; i += 1) {
        if (point._search.indexOf(tokens[i]) === -1) return false;
      }
      return true;
    });
  }

  function buildMeta(point) {
    var labels = point._tagLabels;
    var shown = labels.slice(0, 2);
    var meta = [];
    if (point._dateLabel) meta.push(point._dateLabel);
    if (shown.length) {
      meta.push(shown.join('، ') + (labels.length > shown.length ? ' +' + formatCount(labels.length - shown.length) : ''));
    }
    return meta.join(' • ');
  }

  function renderResults(list) {
    if (!resultsEl) return;
    var fragment = document.createDocumentFragment();

    list.forEach(function (point) {
      var item = document.createElement('li');
      item.className = 'travel-map-result';

      var link = document.createElement('a');
      link.className = 'travel-map-result-link';
      link.href = point.url;

      var title = document.createElement('span');
      title.className = 'travel-map-result-title';
      title.textContent = point.title;
      link.appendChild(title);

      var metaText = buildMeta(point);
      if (metaText) {
        var meta = document.createElement('span');
        meta.className = 'travel-map-result-meta';
        meta.textContent = metaText;
        link.appendChild(meta);
      }

      item.appendChild(link);
      fragment.appendChild(item);
    });

    resultsEl.textContent = '';
    resultsEl.appendChild(fragment);
    resultsEl.hidden = list.length === 0;
    if (emptyEl) emptyEl.hidden = list.length !== 0;
  }

  function updateStatus(count, filtering) {
    if (!filtering) {
      setStatus(
        formatCount(count) +
          ' سفرنامه روی نقشه نمایش داده شده است؛ برای رفتن به سفرنامه روی نشانگر یا عنوان آن کلیک کنید.'
      );
      return;
    }

    var parts = ['نمایش ' + formatCount(count) + ' از ' + formatCount(points.length) + ' سفرنامه'];
    if (state.activeTag) {
      parts.push('برچسب: ' + (labelByKey.get(state.activeTag) || state.activeTag));
    }
    var trimmedQuery = normalize(state.query);
    if (trimmedQuery) parts.push('جستجو: «' + trimmedQuery + '»');
    setStatus(parts.join(' • '));
  }

  function update() {
    var filtering = isFiltering();
    var list = filteredPoints();

    updateChipVisibility();
    renderResults(list);
    updateStatus(list.length, filtering);
    if (resetButton) resetButton.hidden = !filtering;

    clusterGroup.clearLayers();
    var markers = list.map(createMarker);
    if (markers.length) clusterGroup.addLayers(markers);

    if (filtering) {
      if (list.length) {
        var bounds = L.latLngBounds(
          list.map(function (point) {
            return [point.lat, point.lng];
          })
        );
        map.fitBounds(bounds, {
          padding: [48, 48],
          maxZoom: list.length === 1 ? 10 : 10.5,
          animate: true
        });
      }
    } else {
      fitIran(true);
    }
  }

  var searchTimer = null;
  function onSearchInput() {
    state.query = searchInput ? searchInput.value : '';
    if (searchTimer) window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(function () {
      searchTimer = null;
      update();
    }, 150);
  }

  if (searchInput) {
    searchInput.addEventListener('input', onSearchInput);
    searchInput.addEventListener('search', onSearchInput);
  }

  if (resetButton) {
    resetButton.addEventListener('click', function () {
      state.query = '';
      state.activeTag = null;
      state.showAllTags = false;
      if (searchInput) searchInput.value = '';
      if (searchTimer) {
        window.clearTimeout(searchTimer);
        searchTimer = null;
      }
      update();
      if (searchInput) searchInput.focus();
    });
  }

  var resizeTimer = null;
  window.addEventListener('resize', function () {
    if (resizeTimer) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      resizeTimer = null;
      map.invalidateSize();
    }, 120);
  });

  update();
  window.requestAnimationFrame(function () {
    map.invalidateSize();
  });
})();

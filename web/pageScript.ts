// Client-side <script> bodies embedded into the dashboard page by page.ts.
// Kept as plain strings (rather than a bundled/served static asset) so the
// dashboard stays a single self-contained HTML response — same choice the
// word-graph pan/zoom feature made. Not covered by node:test; verified by
// hand in a browser, per that same precedent.

// The theme is a lasting preference, not part of the view being looked at, so
// it lives in localStorage rather than in the URL with the tab and filters.
const THEME_STORAGE_KEY = 'keystroke-theme';

// Runs in <head>, before the body paints, so a reload doesn't flash the
// default theme first. An unknown or unreadable value leaves the default.
export function themeRestoreScript(themeIds: readonly string[]): string {
  return `
    try {
      var savedTheme = localStorage.getItem('${THEME_STORAGE_KEY}');
      if (${JSON.stringify(themeIds)}.indexOf(savedTheme) >= 0) {
        document.documentElement.setAttribute('data-theme', savedTheme);
      }
    } catch (err) { /* storage blocked: keep the default */ }
`;
}

export const THEME_PICKER_SCRIPT = `
    (function () {
      var root = document.documentElement;
      var buttons = Array.prototype.slice.call(document.querySelectorAll('[data-theme-button]'));

      function markChosen(id) {
        buttons.forEach(function (button) {
          button.setAttribute('aria-pressed', String(button.getAttribute('data-theme-button') === id));
        });
      }

      buttons.forEach(function (button) {
        button.addEventListener('click', function () {
          var id = button.getAttribute('data-theme-button');
          root.setAttribute('data-theme', id);
          markChosen(id);
          try {
            localStorage.setItem('${THEME_STORAGE_KEY}', id);
          } catch (err) { /* storage blocked: the choice lasts until reload */ }
        });
      });

      var restored = root.getAttribute('data-theme');
      if (restored) markChosen(restored);
    })();`;

export function wheelScript(tabNames: readonly string[]): string {
  return `
    (function () {
      var TAB_NAMES = ${JSON.stringify(tabNames)};
      var SLOT_COUNT = TAB_NAMES.length;
      var STEP = 360 / SLOT_COUNT;
      var wheel = document.querySelector('.wheel');
      var wheelHint = document.querySelector('.wheel-hint');
      var labels = Array.prototype.slice.call(document.querySelectorAll('.spoke-label'));
      var panels = Array.prototype.slice.call(document.querySelectorAll('.tab-panel'));
      var rotation = 0;
      var spinning = false;
      var REVEAL_RADIUS = 260;
      var revealed = true;

      function normalize(deg) {
        var a = deg % 360;
        return a < 0 ? a + 360 : a;
      }

      function opacityForBaseAngle(baseAngle) {
        var effective = normalize(baseAngle + rotation);
        var delta = effective > 180 ? effective - 360 : effective;
        return Math.max(0, Math.cos((delta * Math.PI) / 180));
      }

      function updateOpacities() {
        labels.forEach(function (el) {
          var base = parseFloat(el.getAttribute('data-angle'));
          el.style.opacity = String(opacityForBaseAngle(base));
        });
      }

      function activeTabName() {
        return TAB_NAMES[normalize(-rotation) / STEP];
      }

      function updatePanels() {
        var activeName = activeTabName();
        panels.forEach(function (panel) {
          panel.style.display = panel.getAttribute('data-tab') === activeName ? 'flex' : 'none';
        });
        updateTuck();
        onTabChange();
      }

      function updateTuck() {
        var tucked = activeTabName() === 'Graph' && !revealed;
        wheel.classList.toggle('wheel-tucked', tucked);
        wheelHint.classList.toggle('wheel-tucked', tucked);
      }

      function spin(direction) {
        if (spinning) return;
        spinning = true;
        rotation += direction * STEP;
        wheel.style.setProperty('--wheel-rotation', rotation + 'deg');
        updateOpacities();
        setTimeout(function () {
          updatePanels();
        }, 350);
        setTimeout(function () {
          spinning = false;
        }, 700);
      }

      // Jumps straight to a tab with no spin animation, for restoring the
      // view a reload landed on. Unlike spin(), everything happens
      // synchronously (no setTimeout stagger) so exactly one panel is ever
      // visible. The .wheel-instant class (defined in page.ts, outside the
      // prefers-reduced-motion media query so it always wins) suspends the
      // transform/opacity transitions that make spin() animate; the
      // offsetWidth read forces layout before the class comes back off, so
      // the browser can't coalesce the change and animate it anyway.
      setActiveTab = function (name) {
        var index = TAB_NAMES.indexOf(name);
        if (index < 0) return;
        rotation = -index * STEP;
        wheel.classList.add('wheel-instant');
        wheel.style.setProperty('--wheel-rotation', rotation + 'deg');
        updateOpacities();
        updatePanels();
        void wheel.offsetWidth;
        wheel.classList.remove('wheel-instant');
      };

      updateOpacities();
      updatePanels();
      wheel.addEventListener('click', function (event) {
        var rect = wheel.getBoundingClientRect();
        var center = rect.left + rect.width / 2;
        // Clicking a side grabs the wheel there and pulls it down, so the
        // right side spins the wheel counter-clockwise, not clockwise.
        spin(event.clientX >= center ? -1 : 1);
      });
      wheel.addEventListener('keydown', function (event) {
        if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowRight') {
          event.preventDefault();
          spin(1);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          spin(-1);
        }
      });
      wheel.addEventListener('focus', function () {
        revealed = true;
        updateTuck();
      });
      window.addEventListener('mousemove', function (event) {
        var dx = event.clientX - window.innerWidth / 2;
        var dy = event.clientY - window.innerHeight;
        var near = Math.sqrt(dx * dx + dy * dy) < REVEAL_RADIUS;
        if (near !== revealed) {
          revealed = near;
          updateTuck();
        }
      });
    })();`;
}

export function chartControlsScript(topNOptions: readonly number[]): string {
  return `
    (function () {
      var controls = document.querySelector('.chart-controls');
      var modeButtons = Array.prototype.slice.call(document.querySelectorAll('[data-mode-button]'));
      var topNButtons = Array.prototype.slice.call(document.querySelectorAll('[data-topn-button]'));
      var hideSpaceCheckbox = document.querySelector('.hide-space-checkbox');
      var hideStopwordsCheckbox = document.querySelector('.hide-stopwords-checkbox');
      var hideSinglesCheckbox = document.querySelector('.hide-singles-checkbox');
      var datasets = [
        'words',
        'words-no-stopwords',
        'words-no-singles',
        'words-no-stopwords-no-singles',
        'characters',
        'characters-no-space',
      ];
      var scenes = {};
      // Re-queries every scene element fresh — called once at load, and again
      // by reloadInsightsScenes below whenever RANGE_CONTROL_SCRIPT's range
      // swap replaces the Insights panel's <g class="chart-scenes"> with a
      // freshly fetched set, since the elements cached here would otherwise
      // point at DOM nodes the swap just discarded.
      function refreshScenes() {
        datasets.forEach(function (dataset) {
          ${JSON.stringify(topNOptions)}.forEach(function (n) {
            var key = dataset + '-' + n;
            scenes[key] = document.querySelector('[data-scene="' + key + '"]');
          });
        });
      }
      refreshScenes();

      // The two word filters are independent, so the dataset id is built from
      // both, in the same order page.ts names the pre-rendered scenes.
      function activeDataset() {
        if (controls.getAttribute('data-mode') === 'words') {
          return (
            'words' +
            (hideStopwordsCheckbox.checked ? '-no-stopwords' : '') +
            (hideSinglesCheckbox.checked ? '-no-singles' : '')
          );
        }
        return hideSpaceCheckbox.checked ? 'characters-no-space' : 'characters';
      }

      function activeSceneKey() {
        return activeDataset() + '-' + controls.getAttribute('data-topn');
      }

      function render() {
        clearBarReadouts();
        // Display is switched before the zoom reset (not after): resetChartZoom
        // measures "the active scene" by querying which one is currently
        // display:block, so it has to see the new selection already applied —
        // otherwise, right after a range swap, it would still find whichever
        // scene the server happened to mark visibleByDefault in the freshly
        // fetched markup, not the one the current mode/topN/filter selection
        // actually calls for.
        var active = activeSceneKey();
        Object.keys(scenes).forEach(function (key) {
          scenes[key].style.display = key === active ? 'block' : 'none';
        });
        resetChartZoom();
      }

      modeButtons.forEach(function (button) {
        button.addEventListener('click', function () {
          controls.setAttribute('data-mode', button.getAttribute('data-mode-button'));
          modeButtons.forEach(function (b) {
            b.classList.toggle('active', b === button);
          });
          render();
        });
      });

      topNButtons.forEach(function (button) {
        button.addEventListener('click', function () {
          controls.setAttribute('data-topn', button.getAttribute('data-topn-button'));
          topNButtons.forEach(function (b) {
            b.classList.toggle('active', b === button);
          });
          render();
        });
      });

      hideSpaceCheckbox.addEventListener('change', render);
      hideStopwordsCheckbox.addEventListener('change', render);
      hideSinglesCheckbox.addEventListener('change', render);

      reloadInsightsScenes = function () {
        refreshScenes();
        render();
      };
    })();`;
}

export const BAR_READOUT_SCRIPT = `
    (function () {
      var readouts = Array.prototype.slice.call(document.querySelectorAll('[data-readout]'));
      var clearFns = [];

      function setText(readout, field, text) {
        var el = readout.querySelector('[data-readout-field="' + field + '"]');
        if (el) el.textContent = text;
      }

      function setLabel(readout, field, text) {
        var el = readout.querySelector('[data-readout-label="' + field + '"]');
        if (el) el.textContent = text;
      }

      function clearInsightsReadout(readout) {
        setText(readout, 'word', '—');
        setText(readout, 'rank', '—');
        setText(readout, 'count', '—');
        setText(readout, 'share', '—');
        setText(readout, 'vsTop', '—');
      }

      function updateInsightsReadout(readout, group) {
        var scene = group.closest('.chart-scene');
        if (!scene) {
          clearInsightsReadout(readout);
          return;
        }
        var word = group.getAttribute('data-word');
        var count = parseFloat(group.getAttribute('data-count'));
        var rank = group.getAttribute('data-rank');
        var total = parseFloat(scene.getAttribute('data-total'));
        var distinct = parseFloat(scene.getAttribute('data-distinct'));
        var topCount = parseFloat(scene.getAttribute('data-top-count'));
        var isWords = scene.getAttribute('data-unit') === 'words';

        setLabel(readout, 'count', isWords ? 'Times typed' : 'Times pressed');
        setLabel(readout, 'share', isWords ? 'Share of all words typed' : 'Share of all key presses');

        setText(readout, 'word', '"' + word + '"');
        setText(
          readout,
          'rank',
          '#' + rank + ' of ' + distinct.toLocaleString() + (isWords ? ' words typed' : ' keys pressed'),
        );
        setText(readout, 'count', count.toLocaleString());
        setText(readout, 'share', total > 0 ? ((count / total) * 100).toFixed(1) + '%' : '—');
        if (rank === '1' || !(topCount > 0)) {
          setText(readout, 'vsTop', '—');
        } else {
          setText(readout, 'vsTop', Math.round((count / topCount) * 100) + '% as often as the top');
        }
      }

      function clearStruggleReadout(readout) {
        setText(readout, 'word', '—');
        setText(readout, 'rank', '—');
        setText(readout, 'score', '—');
        setText(readout, 'occurrences', '—');
        setText(readout, 'medianGap', '—');
        setText(readout, 'backspaces', '—');
      }

      function updateStruggleReadout(readout, group) {
        var word = group.getAttribute('data-word');
        var rank = group.getAttribute('data-rank');
        var occurrences = parseFloat(group.getAttribute('data-occurrences'));
        setText(readout, 'word', '"' + word + '"');
        setText(readout, 'rank', rank === '1' ? '#1 hardest' : '#' + rank + ' hardest');
        setText(readout, 'score', group.getAttribute('data-score'));
        setText(readout, 'occurrences', occurrences.toLocaleString() + '×');
        setText(readout, 'medianGap', group.getAttribute('data-median-ms') + ' ms');
        setText(readout, 'backspaces', group.getAttribute('data-backspaces'));
      }

      function clearHighlight(svg) {
        var activeScenes = Array.prototype.slice.call(svg.querySelectorAll('.chart-scene.is-hovering'));
        activeScenes.forEach(function (scene) {
          scene.classList.remove('is-hovering');
        });
        var activeGroups = Array.prototype.slice.call(svg.querySelectorAll('.bar-group.is-active'));
        activeGroups.forEach(function (group) {
          group.classList.remove('is-active');
        });
      }

      function setupReadout(readout) {
        var svg = readout.previousElementSibling;
        if (!svg || svg.tagName !== 'svg') return;
        var kind = readout.getAttribute('data-readout');

        function clear() {
          clearHighlight(svg);
          if (kind === 'struggle') {
            clearStruggleReadout(readout);
          } else {
            clearInsightsReadout(readout);
          }
        }

        svg.addEventListener('mouseover', function (event) {
          var group = event.target.closest('.bar-group');
          if (!group) {
            clear();
            return;
          }
          var scene = group.closest('.chart-scene');
          if (!scene) {
            clear();
            return;
          }
          clearHighlight(svg);
          scene.classList.add('is-hovering');
          group.classList.add('is-active');
          if (kind === 'struggle') {
            updateStruggleReadout(readout, group);
          } else {
            updateInsightsReadout(readout, group);
          }
        });

        svg.addEventListener('mouseleave', clear);

        clearFns.push(clear);
      }

      readouts.forEach(setupReadout);

      clearBarReadouts = function () {
        clearFns.forEach(function (fn) {
          fn();
        });
      };
    })();`;

// Mouse, pen and touch all arrive as pointer events, so one pointer pans and
// two pinch-zoom without a second code path for touch.
export function graphZoomScript(narrowMaxWidth: number): string {
  return `
    (function () {
      // Hiding stop words swaps in a whole different node/edge set (and
      // therefore a differently-shaped layout), not just a filtered view
      // of the same one — so each scene gets its own <svg>, and each of
      // those gets its own independent zoom/pan state, rather than one
      // shared viewport trying to serve two unrelated layouts.
      var svgs = Array.prototype.slice.call(document.querySelectorAll('.graph-svg'));

      // The layout is wide, so fitting all of it into a portrait phone shrinks
      // every word to a dot. There it fills the height instead and starts on
      // the middle, with the rest a drag away.
      var narrow = window.matchMedia('(max-width: ${narrowMaxWidth}px) and (orientation: portrait)');
      function fitToShape() {
        svgs.forEach(function (svg) {
          svg.setAttribute('preserveAspectRatio', narrow.matches ? 'xMidYMid slice' : 'xMidYMid meet');
        });
      }
      narrow.addEventListener('change', fitToShape);
      fitToShape();

      function setupGraphZoom(svg) {
        var viewport = svg.querySelector('.graph-viewport');
        var MIN_SCALE = 0.5;
        var MAX_SCALE = 4;
        var scale = 1;
        var translateX = 0;
        var translateY = 0;
        // Pointers currently down, by pointerId, at their last position.
        var pointers = new Map();

        function applyTransform() {
          viewport.setAttribute('transform', 'translate(' + translateX + ',' + translateY + ') scale(' + scale + ')');
        }

        function svgPoint(clientX, clientY) {
          var pt = svg.createSVGPoint();
          pt.x = clientX;
          pt.y = clientY;
          var ctm = svg.getScreenCTM();
          return pt.matrixTransform(ctm.inverse());
        }

        // Scales around a point, so whatever is under it stays put.
        function zoomAt(point, factor) {
          var newScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
          translateX = point.x - ((point.x - translateX) / scale) * newScale;
          translateY = point.y - ((point.y - translateY) / scale) * newScale;
          scale = newScale;
        }

        // Where the pointers are as a group: their middle, and how far apart.
        function gesture() {
          var points = Array.from(pointers.values());
          var a = points[0];
          var b = points[1] || a;
          return {
            center: svgPoint((a.x + b.x) / 2, (a.y + b.y) / 2),
            spread: Math.hypot(a.x - b.x, a.y - b.y),
          };
        }

        svg.addEventListener(
          'wheel',
          function (event) {
            event.preventDefault();
            zoomAt(svgPoint(event.clientX, event.clientY), event.deltaY < 0 ? 1.1 : 1 / 1.1);
            applyTransform();
          },
          { passive: false },
        );

        svg.addEventListener('pointerdown', function (event) {
          pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        });

        // On window, so a drag that leaves the graph keeps going.
        window.addEventListener('pointermove', function (event) {
          if (!pointers.has(event.pointerId)) return;
          var before = gesture();
          pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
          var after = gesture();
          translateX += after.center.x - before.center.x;
          translateY += after.center.y - before.center.y;
          if (before.spread > 0 && after.spread > 0) {
            zoomAt(after.center, after.spread / before.spread);
          }
          applyTransform();
        });

        function release(event) {
          pointers.delete(event.pointerId);
        }
        window.addEventListener('pointerup', release);
        window.addEventListener('pointercancel', release);

        applyTransform();
      }

      svgs.forEach(setupGraphZoom);
    })();`;
}

// Names a hovered satellite in an overlay above the graph — the word only, no
// stats — and softly blurs every cluster except the hovered one, so the word
// is readable over a dense cloud and the dot itself stays easy to find. The
// overlay is a fixed-position element outside the SVG, so no node can draw on
// top of it and zoom/pan transforms never touch it; it hides on wheel/drag
// rather than tracking a dot that is moving underneath it.
export const GRAPH_HOVER_SCRIPT = `
    (function () {
      var tip = document.createElement('div');
      tip.className = 'graph-tip';
      document.body.appendChild(tip);

      function clear() {
        tip.classList.remove('show');
        document.querySelectorAll('.graph-svg.satellite-hover').forEach(function (svg) {
          svg.classList.remove('satellite-hover');
        });
        document.querySelectorAll('.graph-cluster.active').forEach(function (cluster) {
          cluster.classList.remove('active');
        });
      }

      document.addEventListener('mouseover', function (event) {
        var satellite = event.target.closest && event.target.closest('.graph-satellite');
        clear();
        if (!satellite) return;
        var svg = satellite.closest('.graph-svg');
        var dot = satellite.querySelector('circle').getBoundingClientRect();
        tip.textContent = satellite.getAttribute('data-word');
        tip.style.left = dot.left + dot.width / 2 + 'px';
        tip.style.top = dot.top + 'px';
        tip.classList.add('show');
        satellite.closest('.graph-cluster').classList.add('active');
        svg.classList.add('satellite-hover');
      });

      document.addEventListener('wheel', clear, { passive: true });
      // Not mousedown: a tap sends that after mouseover, which would hide the
      // word the same tap had just shown.
      document.addEventListener('pointerdown', clear);
    })();`;

// Two independent filters, so four pre-rendered scenes; the id is assembled
// from the checkboxes the same way chartControlsScript builds its dataset id.
export const GRAPH_FILTERS_SCRIPT = `
    (function () {
      var stopWordsCheckbox = document.querySelector('.hide-graph-stopwords-checkbox');
      var singlesCheckbox = document.querySelector('.hide-graph-singles-checkbox');
      if (!stopWordsCheckbox || !singlesCheckbox) return;
      var scenes = Array.prototype.slice.call(document.querySelectorAll('[data-graph-scene]'));

      function render() {
        var active =
          'graph' +
          (stopWordsCheckbox.checked ? '-no-stopwords' : '') +
          (singlesCheckbox.checked ? '-no-singles' : '');
        scenes.forEach(function (scene) {
          scene.style.display = scene.getAttribute('data-graph-scene') === active ? 'block' : 'none';
        });
      }

      stopWordsCheckbox.addEventListener('change', render);
      singlesCheckbox.addEventListener('change', render);
    })();`;

// Struggle has one filter and two scenes. Unlike the graph toggles it has to
// clear the readout and reset zoom first, in that order, because the Struggle
// panel shares the bar-readout and chart-zoom machinery with Insights — same
// contract as chartControlsScript's render().
export const STRUGGLE_FILTER_SCRIPT = `
    (function () {
      var checkbox = document.querySelector('.hide-struggle-singles-checkbox');
      if (!checkbox) return;
      var panel = document.querySelector('.tab-panel[data-tab="Struggle"]');
      if (!panel) return;
      var scenes = Array.prototype.slice.call(panel.querySelectorAll('.chart-scene'));

      checkbox.addEventListener('change', function () {
        clearBarReadouts();
        resetChartZoom();
        var active = checkbox.checked ? 'struggle-no-singles' : 'struggle';
        scenes.forEach(function (scene) {
          scene.style.display = scene.getAttribute('data-scene') === active ? 'block' : 'none';
        });
      });
    })();`;

// The geometry the server drew the bars with. Passed in rather than restated as
// literals here: the client re-lays out every bar on the first scroll or pan, so
// if these ever disagreed with page.ts the chart would silently jump to a
// different scale on first interaction — a visual-only failure nothing would
// type-check or test.
export interface ChartGeometry {
  MARGIN_LEFT: number;
  MARGIN_TOP: number;
  MARGIN_RIGHT: number;
  SVG_HEIGHT: number;
  // What the server drew with. The client widens or narrows it to the window.
  CHART_WIDTH: number;
  CHART_HEIGHT: number;
  BAR_GAP_RATIO: number;
  LABEL_Y_OFFSET: number;
  LABEL_MIN_SLOT_WIDTH: number;
  TICK_COUNT: number;
}

// Bar-geometry and nice-tick math restated here for the browser, rather than
// imported from web/chart.ts — deliberate duplication (see chart.ts's
// comment) matching the no-build-step, single-self-contained-response
// precedent set by graphZoomScript above.
export function chartZoomScript(geometry: ChartGeometry): string {
  const declarations = Object.entries(geometry)
    .map(([name, value]) => `      var ${name} = ${JSON.stringify(value)};`)
    .join('\n');
  return `
    (function () {
${declarations}
      // Interaction tuning, with no server-side counterpart.
      var MIN_BARS = 3;
      var MIN_PLOT_WIDTH = 240;
      var ZOOM_FACTOR = 1.1;
      var DRAG_CLICK_THRESHOLD = 3;

      // Twin of computeYAxisTicks in web/chart.ts.
      function computeYAxisTicks(maxCount) {
        if (maxCount <= 0) return [0];
        var roughStep = maxCount / TICK_COUNT;
        var magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
        var normalized = roughStep / magnitude;
        var niceNormalized;
        if (normalized <= 1) niceNormalized = 1;
        else if (normalized <= 2) niceNormalized = 2;
        else if (normalized <= 5) niceNormalized = 5;
        else niceNormalized = 10;
        var step = niceNormalized * magnitude;
        var topTick = Math.ceil(maxCount / step) * step;
        var ticks = [];
        for (var tick = 0; tick <= topTick; tick += step) {
          ticks.push(Math.round(tick));
        }
        return ticks;
      }

      // Twin of tickToY in web/chart.ts.
      function tickToY(tick, topTick) {
        if (topTick <= 0) return CHART_HEIGHT;
        return CHART_HEIGHT * (1 - tick / topTick);
      }

      function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
      }

      function setupChartZoom(panel) {
        var svg = panel.querySelector('svg');
        if (!svg) return;
        var statusEl = panel.querySelector('.zoom-status');
        // One window per scene (words-10, words-25, characters-no-space-50,
        // the single struggle scene, etc.) so each Top-N/dataset combo can be
        // zoomed independently — though in practice resetAll() below wipes
        // every scene's window on any chart-controls change, so state never
        // actually survives a scene switch; this just avoids losing the
        // in-progress zoom on the *active* scene between two wheel events.
        var windows = new WeakMap();
        var plotWidth = CHART_WIDTH;

        // Matches the drawing's shape to the space it has. The server can't
        // know the window, so it draws at CHART_WIDTH; scaling that to fit
        // would leave the sides empty, and stretching it would distort the
        // text. Only the plot's width changes, so text and heights keep one
        // scale, and each scene keeps its zoom.
        function fitToWindow() {
          var box = svg.getBoundingClientRect();
          // A hidden tab has no size; the observer fires again when it's shown.
          if (!box.width || !box.height) return;
          var viewWidth = (SVG_HEIGHT * box.width) / box.height;
          var next = Math.max(MIN_PLOT_WIDTH, viewWidth - MARGIN_LEFT - MARGIN_RIGHT);
          if (Math.abs(next - plotWidth) < 0.5) return;
          plotWidth = next;
          svg.setAttribute('viewBox', '0 0 ' + (MARGIN_LEFT + plotWidth + MARGIN_RIGHT) + ' ' + SVG_HEIGHT);
          svg.querySelector('defs rect').setAttribute('width', plotWidth);
          allScenes().forEach(applyScene);
        }

        function svgPoint(clientX, clientY) {
          var pt = svg.createSVGPoint();
          pt.x = clientX;
          pt.y = clientY;
          var ctm = svg.getScreenCTM();
          return pt.matrixTransform(ctm.inverse());
        }

        function activeScene() {
          return svg.querySelector('.chart-scene[style*="display: block"]') || svg.querySelector('.chart-scene');
        }

        function allScenes() {
          return Array.prototype.slice.call(svg.querySelectorAll('.chart-scene'));
        }

        function sceneBars(scene) {
          return Array.prototype.slice.call(scene.querySelectorAll('.bar-group'));
        }

        function windowFor(scene) {
          var w = windows.get(scene);
          if (!w) {
            w = { start: 0, count: sceneBars(scene).length };
            windows.set(scene, w);
          }
          return w;
        }

        function updateStatus(win, total) {
          if (!statusEl) return;
          var zoomed = total > 0 && win.count < total;
          if (!zoomed) {
            statusEl.innerHTML = 'Scroll to zoom, drag to pan';
            return;
          }
          var first = Math.round(win.start) + 1;
          var last = Math.min(total, Math.round(win.start + win.count));
          statusEl.innerHTML =
            '#' + first + '&ndash;' + last + ' of ' + total + ' <button type="button" class="zoom-reset">Reset</button>';
          var resetButton = statusEl.querySelector('.zoom-reset');
          if (resetButton) {
            resetButton.addEventListener('click', function () {
              resetScene(activeScene());
            });
          }
        }

        function applyScene(scene) {
          var bars = sceneBars(scene);
          var total = bars.length;
          var win = windowFor(scene);

          if (total === 0) {
            win.start = 0;
            win.count = 0;
            var emptyGridlines = scene.querySelector('.gridlines');
            if (emptyGridlines) {
              while (emptyGridlines.firstChild) emptyGridlines.removeChild(emptyGridlines.firstChild);
            }
            if (scene === activeScene()) updateStatus(win, total);
            return;
          }

          win.count = clamp(win.count, Math.min(MIN_BARS, total), total);
          win.start = clamp(win.start, 0, Math.max(0, total - win.count));

          var slotWidth = plotWidth / win.count;
          var barWidth = slotWidth * (1 - BAR_GAP_RATIO);
          var showLabels = slotWidth >= LABEL_MIN_SLOT_WIDTH;

          var windowMax = 0;
          bars.forEach(function (group, i) {
            if (i >= win.start - 1 && i < win.start + win.count + 1) {
              var count = parseFloat(group.getAttribute('data-count'));
              if (count > windowMax) windowMax = count;
            }
          });
          var ticks = computeYAxisTicks(windowMax);
          var topTick = ticks[ticks.length - 1];

          bars.forEach(function (group, i) {
            var inWindow = i >= win.start - 1 && i < win.start + win.count + 1;
            if (!inWindow) {
              group.style.display = 'none';
              return;
            }
            group.style.display = '';
            var count = parseFloat(group.getAttribute('data-count'));
            var x = MARGIN_LEFT + (i - win.start) * slotWidth + (slotWidth - barWidth) / 2;
            var barHeight = CHART_HEIGHT - tickToY(count, topTick);
            var y = MARGIN_TOP + tickToY(count, topTick);

            var bar = group.querySelector('.bar, .bar-struggle');
            var hit = group.querySelector('.bar-hit');
            if (bar) {
              bar.setAttribute('x', x);
              bar.setAttribute('y', y);
              bar.setAttribute('width', barWidth);
              bar.setAttribute('height', Math.max(0, barHeight));
            }
            if (hit) {
              hit.setAttribute('x', x);
              hit.setAttribute('width', barWidth);
            }
          });

          var labels = Array.prototype.slice.call(scene.querySelectorAll('.word-label'));
          labels.forEach(function (label, i) {
            var centerInWindow = i >= win.start && i < win.start + win.count;
            if (!centerInWindow) {
              label.style.display = 'none';
              return;
            }
            var x = MARGIN_LEFT + (i - win.start) * slotWidth + (slotWidth - barWidth) / 2;
            var labelX = x + barWidth / 2;
            var labelY = MARGIN_TOP + CHART_HEIGHT + LABEL_Y_OFFSET;
            label.setAttribute('x', labelX);
            label.setAttribute('y', labelY);
            label.setAttribute('transform', 'rotate(-45 ' + labelX + ' ' + labelY + ')');
            label.style.display = showLabels ? '' : 'none';
          });

          var gridlines = scene.querySelector('.gridlines');
          if (gridlines) {
            while (gridlines.firstChild) gridlines.removeChild(gridlines.firstChild);
            ticks.forEach(function (tick) {
              var y = MARGIN_TOP + tickToY(tick, topTick);
              var line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
              line.setAttribute('class', 'gridline');
              line.setAttribute('x1', MARGIN_LEFT);
              line.setAttribute('y1', y);
              line.setAttribute('x2', MARGIN_LEFT + plotWidth);
              line.setAttribute('y2', y);
              gridlines.appendChild(line);
              var text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
              text.setAttribute('class', 'axis-label');
              text.setAttribute('x', MARGIN_LEFT - 10);
              text.setAttribute('y', y + 4);
              text.setAttribute('text-anchor', 'end');
              text.textContent = String(tick);
              gridlines.appendChild(text);
            });
          }

          if (scene === activeScene()) updateStatus(win, total);
        }

        function apply() {
          var scene = activeScene();
          if (scene) applyScene(scene);
        }

        function resetScene(scene) {
          if (!scene) return;
          windows.set(scene, { start: 0, count: sceneBars(scene).length });
          applyScene(scene);
        }

        // Wipes every scene's zoom back to full, not just the active one —
        // otherwise a scene zoomed earlier would still show that stale
        // window's geometry the next time chart-controls makes it active
        // again.
        function resetAll() {
          allScenes().forEach(resetScene);
        }

        var pending = false;
        function scheduleApply() {
          if (pending) return;
          pending = true;
          requestAnimationFrame(function () {
            pending = false;
            apply();
          });
        }

        svg.addEventListener(
          'wheel',
          function (event) {
            var scene = activeScene();
            if (!scene) return;
            var total = sceneBars(scene).length;
            if (total === 0) return;
            event.preventDefault();
            var win = windowFor(scene);
            var point = svgPoint(event.clientX, event.clientY);
            var frac = clamp((point.x - MARGIN_LEFT) / plotWidth, 0, 1);
            var anchor = win.start + frac * win.count;
            var factor = event.deltaY < 0 ? 1 / ZOOM_FACTOR : ZOOM_FACTOR;
            var newCount = clamp(Math.round(win.count * factor), Math.min(MIN_BARS, total), total);
            var newStart = clamp(anchor - frac * newCount, 0, Math.max(0, total - newCount));
            win.count = newCount;
            win.start = newStart;
            scheduleApply();
          },
          { passive: false },
        );

        var dragging = false;
        var dragStartClient = null;
        var dragStartWin = null;
        var dragMoved = false;

        svg.addEventListener('mousedown', function (event) {
          var scene = activeScene();
          if (!scene) return;
          dragging = true;
          dragMoved = false;
          dragStartClient = { x: event.clientX, y: event.clientY };
          var win = windowFor(scene);
          dragStartWin = { start: win.start, count: win.count };
          svg.classList.add('is-panning');
        });

        window.addEventListener('mousemove', function (event) {
          if (!dragging) return;
          var scene = activeScene();
          if (!scene) return;
          var dx = event.clientX - dragStartClient.x;
          if (Math.abs(dx) > DRAG_CLICK_THRESHOLD) dragMoved = true;
          if (!dragMoved) return;
          var startPoint = svgPoint(dragStartClient.x, dragStartClient.y);
          var currentPoint = svgPoint(event.clientX, event.clientY);
          var barsPerPx = dragStartWin.count / plotWidth;
          var deltaBars = (currentPoint.x - startPoint.x) * barsPerPx;
          var win = windowFor(scene);
          var total = sceneBars(scene).length;
          win.start = clamp(dragStartWin.start - deltaBars, 0, Math.max(0, total - win.count));
          scheduleApply();
        });

        window.addEventListener('mouseup', function () {
          if (dragging) {
            svg.classList.remove('is-panning');
          }
          dragging = false;
        });

        svg.addEventListener('dblclick', function (event) {
          event.preventDefault();
          resetScene(activeScene());
        });

        svg.addEventListener('keydown', function (event) {
          var scene = activeScene();
          if (!scene) return;
          var total = sceneBars(scene).length;
          if (total === 0) return;
          var win = windowFor(scene);
          if (event.key === 'Escape') {
            event.preventDefault();
            resetScene(scene);
          } else if (event.key === 'ArrowLeft') {
            event.preventDefault();
            win.start = clamp(win.start - 1, 0, Math.max(0, total - win.count));
            scheduleApply();
          } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            win.start = clamp(win.start + 1, 0, Math.max(0, total - win.count));
            scheduleApply();
          } else if (event.key === '+' || event.key === '=') {
            event.preventDefault();
            var newCount = clamp(Math.round(win.count / ZOOM_FACTOR), Math.min(MIN_BARS, total), total);
            win.start = clamp(win.start + (win.count - newCount) / 2, 0, Math.max(0, total - newCount));
            win.count = newCount;
            scheduleApply();
          } else if (event.key === '-') {
            event.preventDefault();
            var newCount2 = clamp(Math.round(win.count * ZOOM_FACTOR), Math.min(MIN_BARS, total), total);
            win.start = clamp(win.start - (newCount2 - win.count) / 2, 0, Math.max(0, total - newCount2));
            win.count = newCount2;
            scheduleApply();
          }
        });

        panel.chartZoomReset = resetAll;
        resetAll();
        fitToWindow();
        new ResizeObserver(fitToWindow).observe(svg);
      }

      var panels = Array.prototype.slice.call(document.querySelectorAll('.tab-panel[data-tab="Insights"], .tab-panel[data-tab="Struggle"]'));
      panels.forEach(setupChartZoom);

      resetChartZoom = function () {
        panels.forEach(function (panel) {
          if (typeof panel.chartZoomReset === 'function') panel.chartZoomReset();
        });
      };
    })();`;
}

// Programs tab: a scrollable list rather than a bar chart, so it reuses the
// same "container gets is-hovering, item gets is-active" idiom as
// BAR_READOUT_SCRIPT, but only to highlight the row being read. Every row's
// stats are rendered server-side and always visible: hiding them until hover
// meant programs could only be compared one at a time.
export const PROGRAM_LIST_SCRIPT = `
    (function () {
      var list = document.querySelector('.program-list');
      if (!list) return;
      var controls = document.querySelector('.programs-controls');
      var sortButtons = Array.prototype.slice.call(document.querySelectorAll('[data-sort-button]'));

      function clearActive() {
        list.classList.remove('is-hovering');
        var active = list.querySelector('.program-row.is-active');
        if (active) active.classList.remove('is-active');
      }

      function setActive(row) {
        clearActive();
        list.classList.add('is-hovering');
        row.classList.add('is-active');
      }

      list.addEventListener('mouseover', function (event) {
        var row = event.target.closest('.program-row');
        if (!row) return;
        setActive(row);
      });
      list.addEventListener('mouseleave', clearActive);

      list.addEventListener('focusin', function (event) {
        var row = event.target.closest('.program-row');
        if (!row) return;
        setActive(row);
      });
      list.addEventListener('focusout', function (event) {
        var next = event.relatedTarget;
        if (next && list.contains(next)) return;
        clearActive();
      });

      // Rows carry both ranks from the server, so switching modes is a reseat
      // of existing nodes — no re-render, no refetch. Moving the real nodes
      // (rather than CSS \`order\`) keeps Tab and screen-reader order matching
      // what is on screen.
      function applySort(mode) {
        var attr = mode === 'recent' ? 'data-order-recent' : 'data-order-used';
        var rows = Array.prototype.slice.call(list.querySelectorAll('.program-row'));
        rows.sort(function (a, b) {
          return parseInt(a.getAttribute(attr), 10) - parseInt(b.getAttribute(attr), 10);
        });
        // appendChild moves an existing node, so one pass through a fragment
        // reseats the whole list in a single reflow.
        var fragment = document.createDocumentFragment();
        rows.forEach(function (row) { fragment.appendChild(row); });
        list.appendChild(fragment);
      }

      if (controls) {
        sortButtons.forEach(function (button) {
          button.addEventListener('click', function () {
            var mode = button.getAttribute('data-sort-button');
            list.setAttribute('data-sort', mode);
            sortButtons.forEach(function (b) {
              b.classList.toggle('active', b === button);
            });
            applySort(mode);
            list.scrollTop = 0;
          });
        });
      }
    })();`;

// The Sessions tab's only script: the hide-empty-windows toggle on each
// expanded capture file. Expansion itself is native <details>, so there is
// nothing here to open or close.
export const SESSION_LIST_SCRIPT = `
    (function () {
      var checkboxes = Array.prototype.slice.call(document.querySelectorAll('.hide-empty-spans-checkbox'));
      checkboxes.forEach(function (checkbox) {
        var details = checkbox.closest('.session-details');
        if (!details) return;
        var spans = details.querySelector('.session-spans');
        if (!spans) return;

        function render() {
          spans.classList.toggle('hide-empty', checkbox.checked);
        }

        checkbox.addEventListener('change', render);
        render();
      });
    })();`;

// The date-range control (presets + custom from/to) plus the view-state
// layer that survives the full page reload a range change causes: it
// restores the wheel tab and every filter/sort toggle from the URL on load,
// and keeps the URL in sync with them afterwards so picking a new range (or
// a preset button, or a bookmark/share of the current URL) carries the rest
// of the view forward instead of resetting it. Deliberately does NOT cover
// the per-file "hide empty windows" checkboxes on the Sessions tab (no
// stable key ties one to a URL param, and a range change usually changes
// which files are even on the page) or any zoom/pan state (no accessor
// exists, and render() resets zoom by design wherever it's called below).
//
// Emitted last in the <script> block, which is load-bearing twice over: it
// runs after wheelScript, so setActiveTab already exists; and after every
// other IIFE, so clearBarReadouts/resetChartZoom are the real functions by
// the time chartControlsScript's render() (reached via a restored button
// click) calls them.
export const RANGE_CONTROL_SCRIPT = `
    (function () {
      var FLAG_SELECTORS = {
        space: '.hide-space-checkbox',
        stop: '.hide-stopwords-checkbox',
        one: '.hide-singles-checkbox',
        gstop: '.hide-graph-stopwords-checkbox',
        gone: '.hide-graph-singles-checkbox',
        sone: '.hide-struggle-singles-checkbox',
      };
      var FLAG_KEYS = Object.keys(FLAG_SELECTORS);
      var FLAG_GROUP = {
        space: 'insights', stop: 'insights', one: 'insights',
        gstop: 'graph', gone: 'graph',
        sone: 'struggle',
      };

      // Read once, before restoreViewState() below can change any of them —
      // "default" is whatever the server actually rendered as the starting
      // state, not a literal repeated from page.ts. A control that isn't on
      // the page (e.g. .program-list in its empty state) defaults to null
      // and simply never contributes a param.
      var firstPanel = document.querySelector('.tab-panel');
      var DEFAULT_TAB = firstPanel ? firstPanel.getAttribute('data-tab') : null;
      var chartControlsEl = document.querySelector('.chart-controls');
      var DEFAULT_MODE = chartControlsEl ? chartControlsEl.getAttribute('data-mode') : null;
      var DEFAULT_TOPN = chartControlsEl ? chartControlsEl.getAttribute('data-topn') : null;
      var programListEl = document.querySelector('.program-list');
      var DEFAULT_SORT = programListEl ? programListEl.getAttribute('data-sort') : null;

      // ---- serialize the page's current view state into a compact param set ----
      function currentStateParams() {
        var params = new URLSearchParams();

        var activePanel = document.querySelector('.tab-panel:not([style*="display: none"])');
        var activeTab = activePanel ? activePanel.getAttribute('data-tab') : null;
        if (activeTab && activeTab !== DEFAULT_TAB) {
          params.set('tab', activeTab);
        }

        if (chartControlsEl) {
          var mode = chartControlsEl.getAttribute('data-mode');
          if (mode && mode !== DEFAULT_MODE) params.set('mode', mode);
          var topn = chartControlsEl.getAttribute('data-topn');
          if (topn && topn !== DEFAULT_TOPN) params.set('n', topn);
        }

        if (programListEl) {
          var sort = programListEl.getAttribute('data-sort');
          if (sort && sort !== DEFAULT_SORT) params.set('sort', sort);
        }

        var flags = FLAG_KEYS.filter(function (key) {
          var el = document.querySelector(FLAG_SELECTORS[key]);
          return el && el.checked;
        });
        if (flags.length > 0) params.set('f', flags.join(','));

        return params;
      }

      // Merges from/to onto an existing param set — used both when
      // navigating to a new range (from/to change, everything else carries
      // forward) and when writing the current state back mid-session
      // (from/to carry forward, everything else changes).
      function withDateRange(params, from, to) {
        var next = new URLSearchParams(params.toString());
        if (from) { next.set('from', from); } else { next.delete('from'); }
        if (to) { next.set('to', to); } else { next.delete('to'); }
        return next;
      }

      function navigate(params) {
        var query = params.toString();
        location.assign(query ? '/?' + query : '/');
      }

      // Bumped on every range pick; a fetch response only gets applied if it's
      // still the most recent one requested, so a fast second pick discards
      // the first response instead of racing it into the DOM.
      var rangeRequestSeq = 0;

      // ---- date-preset math: computed here, not on the server, because
      // buildDashboardHtml must stay a pure function of its explicit
      // from/to inputs — embedding the viewer's current date into a
      // server-rendered page would make repeat renders of an unchanged
      // directory stop being byte-identical. ----
      function pad(n) { return n < 10 ? '0' + n : String(n); }
      function toDay(date) {
        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
      }
      function presetRange(id) {
        var now = new Date();
        if (id === 'all') return { from: '', to: '' };
        if (id === 'today') {
          var day = toDay(now);
          return { from: day, to: day };
        }
        if (id === '7d') {
          var start7 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
          return { from: toDay(start7), to: toDay(now) };
        }
        if (id === '30d') {
          var start30 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
          return { from: toDay(start30), to: toDay(now) };
        }
        if (id === 'month') {
          var monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
          return { from: toDay(monthStart), to: toDay(now) };
        }
        return null;
      }

      // ---- the control itself: presets + custom from/to inputs ----
      var rangeControl = document.querySelector('[data-range-control]');
      if (rangeControl) {
        var presetButtons = Array.prototype.slice.call(rangeControl.querySelectorAll('[data-preset]'));
        var fromInput = rangeControl.querySelector('.range-from-input');
        var toInput = rangeControl.querySelector('.range-to-input');
        var insightsPanel = document.querySelector('.tab-panel[data-tab="Insights"]');

        // Marks whichever preset (if any) matches the given from/to — a plain
        // string compare against what that preset computes right now, so
        // "Today" still reads active after a reload later the same day, and
        // stops matching the moment it wouldn't. Called both at load (against
        // whatever range the server actually rendered) and after every swap
        // (against the range just applied).
        function markActivePreset(from, to) {
          presetButtons.forEach(function (button) {
            var preset = presetRange(button.getAttribute('data-preset'));
            button.classList.toggle('active', !!preset && preset.from === from && preset.to === to);
          });
        }

        // Swaps in a new range without a page navigation: pushes the URL (so
        // Back/Forward and bookmarking still work), fetches just the Insights
        // panel's own markup from /insights, and replaces the two containers
        // page.ts renders for exactly this purpose — <div data-range-notice>
        // and <g class="chart-scenes"> — leaving the Sessions/Graph/Programs
        // DOM, scroll position and open tab completely untouched.
        //
        // pushHistory is false when called from the popstate handler below,
        // since the browser has already moved the URL there itself.
        function applyRange(from, to, pushHistory) {
          var mine = ++rangeRequestSeq;
          var target = withDateRange(currentStateParams(), from, to);
          if (pushHistory) {
            var query = target.toString();
            history.pushState(null, '', query ? location.pathname + '?' + query : location.pathname);
          }
          if (insightsPanel) insightsPanel.setAttribute('aria-busy', 'true');

          var fetchParams = new URLSearchParams();
          if (from) fetchParams.set('from', from);
          if (to) fetchParams.set('to', to);
          var fetchQuery = fetchParams.toString();

          fetch('/insights' + (fetchQuery ? '?' + fetchQuery : ''))
            .then(function (response) {
              if (!response.ok) throw new Error('insights fetch failed: ' + response.status);
              return response.json();
            })
            .then(function (payload) {
              // A newer pick already superseded this response — applying it
              // now would flash the DOM back to a stale range.
              if (mine !== rangeRequestSeq) return;

              var scenesGroup = document.querySelector('.chart-scenes');
              if (scenesGroup) scenesGroup.innerHTML = payload.scenes;
              var noticeEl = document.querySelector('[data-range-notice]');
              if (noticeEl) noticeEl.innerHTML = payload.emptyNotice;

              rangeControl.setAttribute('data-from', from);
              rangeControl.setAttribute('data-to', to);
              if (fromInput) fromInput.value = from;
              if (toInput) toInput.value = to;
              markActivePreset(from, to);

              // Re-queries the swapped-in scene elements and re-applies the
              // current mode/topN/filter selection to them — the freshly
              // fetched markup only knows the server's own defaults, not
              // whatever the user had selected before picking this range.
              reloadInsightsScenes();

              if (insightsPanel) insightsPanel.removeAttribute('aria-busy');
            })
            .catch(function () {
              if (mine !== rangeRequestSeq) return;
              // Degrade to a full reload rather than leaving the panel stuck
              // mid-swap — matches the pre-swap behavior exactly.
              navigate(target);
            });
        }

        presetButtons.forEach(function (button) {
          button.addEventListener('click', function () {
            var preset = presetRange(button.getAttribute('data-preset'));
            if (!preset) return;
            applyRange(preset.from, preset.to, true);
          });
        });

        function applyRangeFromInputs() {
          applyRange(fromInput.value, toInput.value, true);
        }
        if (fromInput) fromInput.addEventListener('change', applyRangeFromInputs);
        if (toInput) toInput.addEventListener('change', applyRangeFromInputs);

        markActivePreset(rangeControl.getAttribute('data-from') || '', rangeControl.getAttribute('data-to') || '');

        // ---- the empty-range notice's reset button ----
        // Delegated (not a direct listener) because applyRange replaces
        // [data-range-notice]'s innerHTML — including this button — on every
        // swap, so any listener bound directly to it would go stale the
        // first time a range actually got reset.
        document.addEventListener('click', function (event) {
          if (event.target.closest('.range-reset')) {
            applyRange('', '', true);
          }
        });

        // ---- Back/Forward across a range change ----
        window.addEventListener('popstate', function () {
          var params = new URLSearchParams(location.search);
          applyRange(params.get('from') || '', params.get('to') || '', false);
        });
      }

      // ---- restore tab + filter/sort state from the URL on load ----
      function restoreViewState() {
        var params = new URLSearchParams(location.search);

        var tab = params.get('tab');
        if (tab) setActiveTab(tab);

        var wantedFlags = (params.get('f') || '').split(',').filter(Boolean);
        var changedByGroup = { insights: false, graph: false, struggle: false };
        FLAG_KEYS.forEach(function (key) {
          var el = document.querySelector(FLAG_SELECTORS[key]);
          if (!el) return;
          var want = wantedFlags.indexOf(key) >= 0;
          if (el.checked !== want) {
            el.checked = want;
            changedByGroup[FLAG_GROUP[key]] = true;
          }
        });

        // Buttons are clicked (not just tagged), so their own click handler
        // runs and does its own render() — that render() picks up whatever
        // checkbox state was just set silently above, so at most one
        // render happens per panel instead of one per restored control.
        var mode = params.get('mode');
        var n = params.get('n');
        var insightsRenderedByButton = false;
        if (mode) {
          var modeButton = document.querySelector('[data-mode-button="' + mode + '"]');
          if (modeButton && !modeButton.classList.contains('active')) {
            modeButton.click();
            insightsRenderedByButton = true;
          }
        }
        if (n) {
          var topnButton = document.querySelector('[data-topn-button="' + n + '"]');
          if (topnButton && !topnButton.classList.contains('active')) {
            topnButton.click();
            insightsRenderedByButton = true;
          }
        }
        // Only reached when a checkbox changed but no button click already
        // covered it — one redundant render is harmless, since render() is
        // idempotent and reads all filter state fresh regardless of which
        // control's event triggered it.
        if (!insightsRenderedByButton && changedByGroup.insights) {
          var anyInsightsCheckbox = document.querySelector(FLAG_SELECTORS.space);
          if (anyInsightsCheckbox) anyInsightsCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (changedByGroup.graph) {
          var anyGraphCheckbox = document.querySelector(FLAG_SELECTORS.gstop);
          if (anyGraphCheckbox) anyGraphCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (changedByGroup.struggle) {
          var struggleCheckbox = document.querySelector(FLAG_SELECTORS.sone);
          if (struggleCheckbox) struggleCheckbox.dispatchEvent(new Event('change', { bubbles: true }));
        }

        var sort = params.get('sort');
        if (sort) {
          var sortButton = document.querySelector('[data-sort-button="' + sort + '"]');
          if (sortButton && !sortButton.classList.contains('active')) {
            sortButton.click();
          }
        }
      }

      if (location.search) {
        try {
          restoreViewState();
        } catch (err) {
          // A restore failure must never block the writer below from
          // registering — otherwise one bad/edited URL param would silently
          // stop every future interaction from updating the URL too.
        }
      }

      // ---- keep the URL in sync with future interactions ----
      function writeState() {
        var current = new URLSearchParams(location.search);
        var next = withDateRange(currentStateParams(), current.get('from') || '', current.get('to') || '');
        var query = next.toString();
        var target = query ? location.pathname + '?' + query : location.pathname;
        if (target !== location.pathname + location.search) {
          history.replaceState(null, '', target);
        }
      }

      // Registered only after the restore above has finished, so neither
      // wheelScript's own initial updatePanels() call nor restoreViewState's
      // setActiveTab()/button clicks write a URL before there is anything
      // real to record.
      onTabChange = writeState;
      document.addEventListener('click', function (event) {
        if (event.target.closest('[data-mode-button], [data-topn-button], [data-sort-button]')) {
          writeState();
        }
      });
      document.addEventListener('change', function (event) {
        if (event.target.matches(Object.keys(FLAG_SELECTORS).map(function (k) { return FLAG_SELECTORS[k]; }).join(', '))) {
          writeState();
        }
      });
    })();`;

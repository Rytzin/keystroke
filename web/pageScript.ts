// Client-side <script> bodies embedded into the dashboard page by page.ts.
// Kept as plain strings (rather than a bundled/served static asset) so the
// dashboard stays a single self-contained HTML response — same choice the
// word-graph pan/zoom feature made. Not covered by node:test; verified by
// hand in a browser, per that same precedent.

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
      datasets.forEach(function (dataset) {
        ${JSON.stringify(topNOptions)}.forEach(function (n) {
          var key = dataset + '-' + n;
          scenes[key] = document.querySelector('[data-scene="' + key + '"]');
        });
      });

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
        resetChartZoom();
        var active = activeSceneKey();
        Object.keys(scenes).forEach(function (key) {
          scenes[key].style.display = key === active ? 'block' : 'none';
        });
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

export const GRAPH_ZOOM_SCRIPT = `
    (function () {
      // Hiding stop words swaps in a whole different node/edge set (and
      // therefore a differently-shaped layout), not just a filtered view
      // of the same one — so each scene gets its own <svg>, and each of
      // those gets its own independent zoom/pan state, rather than one
      // shared viewport trying to serve two unrelated layouts.
      var svgs = Array.prototype.slice.call(document.querySelectorAll('.graph-svg'));

      function setupGraphZoom(svg) {
        var viewport = svg.querySelector('.graph-viewport');
        var nodeGroups = Array.prototype.slice.call(svg.querySelectorAll('.graph-node-group'));
        var MIN_SCALE = 0.5;
        var MAX_SCALE = 4;
        var CHAR_WIDTH_RATIO = 0.6; // average glyph width as a fraction of font-size
        var scale = 1;
        var translateX = 0;
        var translateY = 0;
        var dragging = false;
        var dragStart = null;
        var dragOrigin = null;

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

        function updateLabelVisibility() {
          nodeGroups.forEach(function (group) {
            var radius = parseFloat(group.getAttribute('data-radius'));
            var fontSize = parseFloat(group.getAttribute('data-font-size'));
            var word = group.getAttribute('data-word');
            var onScreenRadius = radius * scale;
            var estimatedTextWidth = word.length * fontSize * CHAR_WIDTH_RATIO;
            var label = group.querySelector('.graph-label');
            label.style.display = onScreenRadius * 2 >= estimatedTextWidth ? 'block' : 'none';
          });
        }

        svg.addEventListener(
          'wheel',
          function (event) {
            event.preventDefault();
            var point = svgPoint(event.clientX, event.clientY);
            var worldX = (point.x - translateX) / scale;
            var worldY = (point.y - translateY) / scale;
            var factor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
            var newScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
            translateX = point.x - worldX * newScale;
            translateY = point.y - worldY * newScale;
            scale = newScale;
            applyTransform();
            updateLabelVisibility();
          },
          { passive: false },
        );

        svg.addEventListener('mousedown', function (event) {
          dragging = true;
          dragStart = { x: event.clientX, y: event.clientY };
          dragOrigin = { x: translateX, y: translateY };
        });

        window.addEventListener('mousemove', function (event) {
          if (!dragging) return;
          var start = svgPoint(dragStart.x, dragStart.y);
          var current = svgPoint(event.clientX, event.clientY);
          translateX = dragOrigin.x + (current.x - start.x);
          translateY = dragOrigin.y + (current.y - start.y);
          applyTransform();
        });

        window.addEventListener('mouseup', function () {
          dragging = false;
        });

        applyTransform();
        updateLabelVisibility();
      }

      svgs.forEach(setupGraphZoom);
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
// precedent set by GRAPH_ZOOM_SCRIPT above.
export function chartZoomScript(geometry: ChartGeometry): string {
  const declarations = Object.entries(geometry)
    .map(([name, value]) => `      var ${name} = ${JSON.stringify(value)};`)
    .join('\n');
  return `
    (function () {
${declarations}
      // Interaction tuning, with no server-side counterpart.
      var MIN_BARS = 3;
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
            statusEl.innerHTML = 'Scroll to zoom &middot; drag to pan';
            return;
          }
          var first = Math.round(win.start) + 1;
          var last = Math.min(total, Math.round(win.start + win.count));
          statusEl.innerHTML =
            '#' + first + '&ndash;' + last + ' of ' + total + ' &middot; <button type="button" class="zoom-reset">Reset</button>';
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

          var slotWidth = CHART_WIDTH / win.count;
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
              line.setAttribute('x2', MARGIN_LEFT + CHART_WIDTH);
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
            var frac = clamp((point.x - MARGIN_LEFT) / CHART_WIDTH, 0, 1);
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
          var barsPerPx = dragStartWin.count / CHART_WIDTH;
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
// BAR_READOUT_SCRIPT but reveals its stats inline on the row itself instead
// of in a separate readout strip below — every row's stats are already in
// the DOM (rendered server-side) and just toggle opacity, so rows never
// change height and the list never reflows under the cursor.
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

      if (controls) {
        sortButtons.forEach(function (button) {
          button.addEventListener('click', function () {
            list.setAttribute('data-sort', button.getAttribute('data-sort-button'));
            sortButtons.forEach(function (b) {
              b.classList.toggle('active', b === button);
            });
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

const video = document.getElementById("video");
const canvas = document.getElementById("canvas");
const ctx = canvas.getContext("2d");

// Off-screen canvas for persistent drawing
const drawingCanvas = document.createElement("canvas");
const dCtx = drawingCanvas.getContext("2d");

const widthSlider      = document.getElementById("videoWidth");
const heightSlider     = document.getElementById("videoHeight");
const widthValue       = document.getElementById("widthValue");
const heightValue      = document.getElementById("heightValue");
const brushSizeSlider  = document.getElementById("brushSize");
const brushSizeValue   = document.getElementById("brushSizeValue");

const fingerCountDisplay   = document.getElementById("fingerCount");
const handStatusDisplay    = document.getElementById("handStatus");
const leftHandCountDisplay = document.getElementById("leftHandCount");
const rightHandCountDisplay= document.getElementById("rightHandCount");

const startBtn       = document.getElementById("start-btn");
const canvasBtn      = document.getElementById("canvas-btn");
const backBtn        = document.getElementById("back-btn");
const clearCanvasBtn = document.getElementById("clear-canvas");
const landingPage    = document.getElementById("landing-page");
const permissionError= document.getElementById("permission-error");

const trackingControls = document.getElementById("tracking-controls");
const canvasControls   = document.getElementById("canvas-controls");
const statsOverlay     = document.getElementById("stats-overlay");
const fingerIndicator  = document.getElementById("finger-indicator");

const viewSignsBtn       = document.getElementById("view-signs-btn");
const signsModal         = document.getElementById("signs-modal");
const closeSignsModalBtn = document.getElementById("close-modal-btn");

const colorDots = document.querySelectorAll(".color-dot");

let canvasWidth  = 800;
let canvasHeight = 600;
let appMode      = "tracking";
let brushSize    = 5;
let brushColor   = "#00f2fe";

// ─── Stroke object model ──────────────────────────────────────────────────────
let strokes       = [];    // { color, size, points[] }
let currentStroke = null;

// ─── Draw continuity ─────────────────────────────────────────────────────────
// We track whether last frame was also drawing so we never get a gap.
let wasDrawing = false;

// ─── Drag state ───────────────────────────────────────────────────────────────
let isDragging      = false;
let dragStrokeIndex = -1;
let dragStartX      = 0;
let dragStartY      = 0;

// ─── Brush-size-by-finger-count debounce ─────────────────────────────────────
// 3 fingers = shrink, 4 fingers = grow. Apply once per gesture hold.
let brushGestureFrames = 0;
const BRUSH_GESTURE_INTERVAL = 4; // apply every N frames while held

// ─── Shape Snap ───────────────────────────────────────────────────────────────
let snapHoldStartTime = null;
let snapAnchorX       = null; // position when stillness began
let snapAnchorY       = null;
let snapPreviewShape  = null;
const SNAP_HOLD_MS        = 5000;
const SNAP_MOVE_THRESHOLD = 18; // px of allowed drift

// ─── Clear gesture ────────────────────────────────────────────────────────────
let clearCounter     = 0;
const CLEAR_THRESHOLD = 15;

// ─────────────────────────────────────────────────────────────────────────────
// Canvas dimensions
// ─────────────────────────────────────────────────────────────────────────────
function updateDimensions() {
    canvasWidth  = parseInt(widthSlider.value);
    canvasHeight = parseInt(heightSlider.value);
    canvas.width        = canvasWidth;
    canvas.height       = canvasHeight;
    drawingCanvas.width = canvasWidth;
    drawingCanvas.height= canvasHeight;
    widthValue.textContent  = `${canvasWidth}px`;
    heightValue.textContent = `${canvasHeight}px`;
}

widthSlider.addEventListener("input",  updateDimensions);
heightSlider.addEventListener("input", updateDimensions);

brushSizeSlider.addEventListener("input", e => {
    brushSize = parseInt(e.target.value);
    brushSizeValue.textContent = `${brushSize}px`;
});

colorDots.forEach(dot => {
    dot.addEventListener("click", () => {
        colorDots.forEach(d => d.classList.remove("active"));
        dot.classList.add("active");
        brushColor = dot.dataset.color;
    });
});

clearCanvasBtn.addEventListener("click", () => {
    strokes = [];
    dCtx.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
});

if (viewSignsBtn && signsModal) {
    viewSignsBtn.addEventListener("click", () => {
        signsModal.classList.remove("hidden");
    });
}
if (closeSignsModalBtn && signsModal) {
    closeSignsModalBtn.addEventListener("click", () => {
        signsModal.classList.add("hidden");
    });
}

updateDimensions();

// ─────────────────────────────────────────────────────────────────────────────
// Stroke rendering  — called whenever strokes[] changes
// ─────────────────────────────────────────────────────────────────────────────
function redrawStrokes() {
    dCtx.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
    for (const stroke of strokes) {
        if (stroke.points.length < 2) continue;
        dCtx.save();
        dCtx.strokeStyle = stroke.color;
        dCtx.lineWidth   = stroke.size;
        dCtx.lineCap     = "round";
        dCtx.lineJoin    = "round";
        dCtx.shadowBlur  = 10;
        dCtx.shadowColor = stroke.color;
        dCtx.beginPath();
        dCtx.moveTo(stroke.points[0].x, stroke.points[0].y);
        for (let i = 1; i < stroke.points.length; i++) {
            dCtx.lineTo(stroke.points[i].x, stroke.points[i].y);
        }
        dCtx.stroke();
        dCtx.restore();
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// Shape detection  — runs on the full stroke point array
// ─────────────────────────────────────────────────────────────────────────────
// ─────────────────────────────────────────────────────────────────────────────
// Corner detection — finds sharp direction-change points in a stroke
// ─────────────────────────────────────────────────────────────────────────────
function findCorners(points, angleThresh = 35, minDist = 12) {
    const corners = [];
    const step = Math.max(1, Math.floor(points.length / 80));
    for (let i = step * 2; i < points.length - step * 2; i += step) {
        const prev = points[i - step * 2];
        const cur  = points[i];
        const next = points[i + step * 2];
        const a1 = Math.atan2(cur.y - prev.y, cur.x - prev.x);
        const a2 = Math.atan2(next.y - cur.y,  next.x - cur.x);
        let diff = Math.abs((a2 - a1) * 180 / Math.PI);
        if (diff > 180) diff = 360 - diff;
        if (diff > angleThresh) {
            // Suppress duplicates that are too close together
            const last = corners[corners.length - 1];
            if (!last || Math.hypot(cur.x - last.x, cur.y - last.y) > minDist) {
                corners.push(cur);
            }
        }
    }
    return corners;
}

// ─────────────────────────────────────────────────────────────────────────────
// Check if a closed polygon is roughly star-shaped (alternating far/near radii)
// ─────────────────────────────────────────────────────────────────────────────
function isStar(points, cx, cy, corners) {
    if (corners.length < 8) return false;
    // Sample radii evenly around the stroke
    const radii = [];
    const step  = Math.max(1, Math.floor(points.length / 20));
    for (let i = 0; i < points.length; i += step) {
        radii.push(Math.hypot(points[i].x - cx, points[i].y - cy));
    }
    if (radii.length < 6) return false;
    // Count alternations between local min and local max
    let alternations = 0;
    for (let i = 1; i < radii.length - 1; i++) {
        const prev = radii[i - 1], cur = radii[i], next = radii[i + 1];
        if ((cur > prev && cur > next) || (cur < prev && cur < next)) alternations++;
    }
    // A 5-point star has ~10 alternations over the sampled radii
    return alternations >= 6;
}

function detectShape(points) {
    if (points.length < 8) return null;

    const xs   = points.map(p => p.x);
    const ys   = points.map(p => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const w    = maxX - minX;
    const h    = maxY - minY;
    const cx   = (minX + maxX) / 2;
    const cy   = (minY + maxY) / 2;

    if (w < 15 || h < 15) return null;

    const first = points[0];
    const last  = points[points.length - 1];

    // ── Closed? ──────────────────────────────────────────────────────────────
    const closeDist = Math.hypot(last.x - first.x, last.y - first.y);
    const diagonal  = Math.hypot(w, h);
    const isClosed  = closeDist < diagonal * 0.28;

    // ── Circular? (low radius variance from centroid) ─────────────────────────
    const radii    = points.map(p => Math.hypot(p.x - cx, p.y - cy));
    const avgR     = radii.reduce((a, b) => a + b, 0) / radii.length;
    const rStdDev  = Math.sqrt(
        radii.map(r => (r - avgR) ** 2).reduce((a, b) => a + b, 0) / radii.length
    );
    const isCircular = isClosed && (rStdDev / avgR) < 0.22;

    // ── Straight line? (max perpendicular deviation) ──────────────────────────
    const lineLen = Math.hypot(last.x - first.x, last.y - first.y);
    let maxDev = 0;
    if (lineLen > 10) {
        const A = last.y  - first.y;
        const B = first.x - last.x;
        const C = last.x  * first.y - first.x * last.y;
        const denom = Math.hypot(A, B);
        for (const p of points) {
            const dev = Math.abs(A * p.x + B * p.y + C) / denom;
            if (dev > maxDev) maxDev = dev;
        }
    }
    const isStraight = !isClosed && maxDev < 14 && lineLen > 20;

    // ── Decision ──────────────────────────────────────────────────────────────
    if (isStraight) {
        return { type: "line", x1: first.x, y1: first.y, x2: last.x, y2: last.y };
    }

    if (isClosed) {
        if (isCircular) {
            return { type: "circle", cx, cy, r: avgR };
        }

        // Count corners to distinguish polygon types
        const corners = findCorners(points, 30, 10);
        const nc      = corners.length;

        // ── Star (many corners with alternating radii) ────────────────────────
        //if (nc >= 8 && isStar(points, cx, cy, corners)) {
        //    return { type: "star", cx, cy, r: Math.max(w, h) / 2 };
        //}

        /* ── Triangle (3 corners) ──────────────────────────────────────────────
        if (nc >= 2 && nc <= 4) {
            // Find the 3 extreme corners by clustering the detected corners
            // Use the actual corner positions for a more accurate triangle
            const topPt    = points.reduce((a, b) => b.y < a.y ? b : a);
            const botLeft  = points.reduce((a, b) =>
                (b.y + (maxY - b.x) > a.y + (maxY - a.x)) ? b : a);
            const botRight = points.reduce((a, b) =>
                (b.y + b.x > a.y + a.x) ? b : a);
            return { type: "triangle", p1: topPt, p2: botLeft, p3: botRight };
        }
            */

        /* ── Diamond (4 corners, tall aspect) ─────────────────────────────────
        if (nc >= 3 && nc <= 5) {
            const aspect = w / h;
            if (aspect > 0.45 && aspect < 2.2) {
                // Check if the extremes are at top/bottom/left/right (diamond)
                const topY    = minY, botY = maxY, leftX = minX, rightX = maxX;
                return {
                    type: "diamond",
                    top:   { x: cx,     y: topY },
                    right: { x: rightX, y: cy   },
                    bot:   { x: cx,     y: botY  },
                    left:  { x: leftX,  y: cy   }
                };
            }
        }    
               */

        // ── Pentagon (5 corners) ──────────────────────────────────────────────
        //if (nc >= 4 && nc <= 6) {
        //    return { type: "pentagon", cx, cy, r: (w + h) / 4 };
        //}

        // ── Hexagon (6+ corners) ──────────────────────────────────────────────
        //if (nc >= 5 && nc <= 8) {
        //    return { type: "hexagon", cx, cy, r: (w + h) / 4 };
        //}

        // ── Square / Rect fallback ────────────────────────────────────────────
        const aspect = w / h;
        if (aspect > 0.72 && aspect < 1.38) {
            const side = (w + h) / 2;
            return { type: "square", cx, cy, side };
        }
        return { type: "rect", x: minX, y: minY, w, h };
    }

    // ── Arrow (open, two direction-changes near the end) ─────────────────────
    const corners = findCorners(points, 40, 15);
    if (corners.length >= 2) {
        // Check if the corners are in the last 40% of the stroke → arrowhead
        const threshold = points.length * 0.6;
        const tailCorners = corners.filter((_, i) => {
            const idx = points.indexOf(corners[i]);
            return idx > threshold;
        });
        if (tailCorners.length >= 2) {
            return {
                type: "arrow",
                x1: first.x, y1: first.y,
                x2: last.x,  y2: last.y,
                headSize: Math.hypot(w, h) * 0.18
            };
        }
    }

    // Fallback for open non-straight strokes: treat as line
    return { type: "line", x1: first.x, y1: first.y, x2: last.x, y2: last.y };
}

// ─────────────────────────────────────────────────────────────────────────────
// Helpers for snap rendering
// ─────────────────────────────────────────────────────────────────────────────
function regularPolygonPts(cx, cy, r, sides, startAngle = -Math.PI / 2) {
    const pts = [];
    for (let i = 0; i <= sides; i++) {
        const a = startAngle + (i / sides) * Math.PI * 2;
        pts.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
    return pts;
}

function tracePolyPath(ctx, pts) {
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
}

// ─────────────────────────────────────────────────────────────────────────────
// Apply snapped shape — replaces last stroke with clean geometry
// ─────────────────────────────────────────────────────────────────────────────
function applySnapToStroke(shapeData, color, size) {
    if (!shapeData || strokes.length === 0) return;

    let pts = [];

    if (shapeData.type === "line") {
        pts = [{ x: shapeData.x1, y: shapeData.y1 }, { x: shapeData.x2, y: shapeData.y2 }];

    } else if (shapeData.type === "circle") {
        pts = regularPolygonPts(shapeData.cx, shapeData.cy, shapeData.r, 80);

    } else if (shapeData.type === "square") {
        const half = shapeData.side / 2;
        const { cx, cy } = shapeData;
        pts = [
            { x: cx - half, y: cy - half },
            { x: cx + half, y: cy - half },
            { x: cx + half, y: cy + half },
            { x: cx - half, y: cy + half },
            { x: cx - half, y: cy - half }
        ];

    } else if (shapeData.type === "rect") {
        const { x, y, w, h } = shapeData;
        pts = [
            { x,      y      },
            { x: x+w, y      },
            { x: x+w, y: y+h },
            { x,      y: y+h },
            { x,      y      }
        ];

    } else if (shapeData.type === "triangle") {
        const { p1, p2, p3 } = shapeData;
        pts = [p1, p2, p3, p1];

    } else if (shapeData.type === "diamond") {
        const { top, right, bot, left } = shapeData;
        pts = [top, right, bot, left, top];

    } else if (shapeData.type === "pentagon") {
        pts = regularPolygonPts(shapeData.cx, shapeData.cy, shapeData.r, 5);

    } else if (shapeData.type === "hexagon") {
        pts = regularPolygonPts(shapeData.cx, shapeData.cy, shapeData.r, 6, 0);

    } else if (shapeData.type === "star") {
        const { cx, cy, r } = shapeData;
        const inner = r * 0.42;
        for (let i = 0; i <= 10; i++) {
            const a   = -Math.PI / 2 + (i / 10) * Math.PI * 2;
            const rad = i % 2 === 0 ? r : inner;
            pts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
        }

    } else if (shapeData.type === "arrow") {
        const { x1, y1, x2, y2, headSize } = shapeData;
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const hs    = headSize;
        pts = [
            { x: x1, y: y1 },
            { x: x2, y: y2 },
            { x: x2 - hs * Math.cos(angle - Math.PI / 6), y: y2 - hs * Math.sin(angle - Math.PI / 6) },
            { x: x2, y: y2 },
            { x: x2 - hs * Math.cos(angle + Math.PI / 6), y: y2 - hs * Math.sin(angle + Math.PI / 6) }
        ];
    }

    strokes[strokes.length - 1] = { color, size, points: pts };
    redrawStrokes();
}

// ─────────────────────────────────────────────────────────────────────────────
// Shape preview overlay  (drawn on main canvas, not drawingCanvas)
// ─────────────────────────────────────────────────────────────────────────────
function drawSnapPreview(shapeData, progress) {
    if (!shapeData) return;
    ctx.save();
    const alpha = 0.35 + progress * 0.65;
    ctx.strokeStyle = `rgba(255, 220, 50, ${alpha})`;
    ctx.lineWidth   = 2.5;
    ctx.setLineDash([7, 4]);

    if (shapeData.type === "line") {
        ctx.beginPath();
        ctx.moveTo(shapeData.x1, shapeData.y1);
        ctx.lineTo(shapeData.x2, shapeData.y2);
        ctx.stroke();

    } else if (shapeData.type === "circle") {
        ctx.beginPath();
        ctx.arc(shapeData.cx, shapeData.cy, shapeData.r + 7, 0, Math.PI * 2);
        ctx.stroke();

    } else if (shapeData.type === "square") {
        const half = shapeData.side / 2 + 7;
        ctx.strokeRect(shapeData.cx - half, shapeData.cy - half, half * 2, half * 2);

    } else if (shapeData.type === "rect") {
        ctx.strokeRect(shapeData.x - 7, shapeData.y - 7, shapeData.w + 14, shapeData.h + 14);

    } else if (shapeData.type === "triangle") {
        const { p1, p2, p3 } = shapeData;
        tracePolyPath(ctx, [p1, p2, p3, p1]);
        ctx.stroke();

    } else if (shapeData.type === "diamond") {
        const { top, right, bot, left } = shapeData;
        tracePolyPath(ctx, [top, right, bot, left, top]);
        ctx.stroke();

    } else if (shapeData.type === "pentagon") {
        tracePolyPath(ctx, regularPolygonPts(shapeData.cx, shapeData.cy, shapeData.r + 7, 5));
        ctx.stroke();

    } else if (shapeData.type === "hexagon") {
        tracePolyPath(ctx, regularPolygonPts(shapeData.cx, shapeData.cy, shapeData.r + 7, 6, 0));
        ctx.stroke();

    } else if (shapeData.type === "star") {
        const { cx, cy, r } = shapeData;
        const inner = (r + 7) * 0.42;
        const outer = r + 7;
        const starPts = [];
        for (let i = 0; i <= 10; i++) {
            const a   = -Math.PI / 2 + (i / 10) * Math.PI * 2;
            const rad = i % 2 === 0 ? outer : inner;
            starPts.push({ x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad });
        }
        tracePolyPath(ctx, starPts);
        ctx.stroke();

    } else if (shapeData.type === "arrow") {
        const { x1, y1, x2, y2, headSize } = shapeData;
        const angle = Math.atan2(y2 - y1, x2 - x1);
        const hs    = headSize;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.moveTo(x2 - hs * Math.cos(angle - Math.PI / 6), y2 - hs * Math.sin(angle - Math.PI / 6));
        ctx.lineTo(x2, y2);
        ctx.lineTo(x2 - hs * Math.cos(angle + Math.PI / 6), y2 - hs * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
    }

    // Shape label badge
    ctx.setLineDash([]);
    ctx.fillStyle    = `rgba(255,220,50,${alpha})`;
    ctx.font         = "bold 11px Outfit";
    ctx.textAlign    = "center";
    ctx.textBaseline = "middle";
    const labelX = (shapeData.cx ?? shapeData.x1 ?? shapeData.x) ?? 0;
    const labelY = (shapeData.cy ?? shapeData.y1 ?? shapeData.y) ?? 0;
    ctx.fillText(shapeData.type.toUpperCase(), labelX, labelY - (shapeData.r ?? 40) - 16);

    ctx.restore();
}

// Hold-progress arc rendered near fingertip
function drawHoldTimer(x, y, progress) {
    ctx.save();
    ctx.strokeStyle = `rgba(255, 220, 50, 0.95)`;
    ctx.lineWidth   = 3;
    ctx.beginPath();
    ctx.arc(x, y - 30, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress);
    ctx.stroke();

    const secsLeft = Math.ceil((1 - progress) * (SNAP_HOLD_MS / 1000));
    ctx.fillStyle     = "rgba(255,220,50,0.95)";
    ctx.font          = "bold 10px Outfit";
    ctx.textAlign     = "center";
    ctx.textBaseline  = "middle";
    ctx.fillText(`${secsLeft}s`, x, y - 30);
    ctx.restore();
}

// ─────────────────────────────────────────────────────────────────────────────
// Drag helper
// ─────────────────────────────────────────────────────────────────────────────
function getStrokeAtPoint(x, y, radius = 22) {
    for (let i = strokes.length - 1; i >= 0; i--) {
        for (const pt of strokes[i].points) {
            if (Math.hypot(pt.x - x, pt.y - y) < radius) return i;
        }
    }
    return -1;
}

// ─────────────────────────────────────────────────────────────────────────────
// MediaPipe Hands setup
// ─────────────────────────────────────────────────────────────────────────────
const hands = new Hands({
    locateFile: file => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
});

hands.setOptions({
    maxNumHands:            2,
    modelComplexity:        1,
    minDetectionConfidence: 0.8,
    minTrackingConfidence:  0.8
});

// ─────────────────────────────────────────────────────────────────────────────
// Finger counting
// FIX: MediaPipe's "Right"/"Left" labels are from the model's POV (mirrored).
//      In a selfie-mirror view, "Right" label = person's LEFT hand.
//      We flip the label here so display says the correct hand.
// ─────────────────────────────────────────────────────────────────────────────
function countFingers(landmarks, isRightHandLabel) {
    const fingerStates = [false, false, false, false, false];

    // Thumb: compare tip vs IP, accounting for which side of frame
    const thumbTip = landmarks[4];
    const thumbIP  = landmarks[3];
    const indexMCP = landmarks[5];

    // isRightHandLabel is MediaPipe's raw label — because of mirroring,
    // "Right" from MediaPipe appears on the LEFT side of the mirrored frame.
    // Thumb logic must match the actual screen direction after mirror.
    if (isRightHandLabel) {
        // On screen (mirrored) MediaPipe "Right" appears on LEFT → thumb extends leftward
        if (thumbTip.x < thumbIP.x && thumbTip.x < indexMCP.x - 0.02) fingerStates[0] = true;
    } else {
        // On screen (mirrored) MediaPipe "Left" appears on RIGHT → thumb extends rightward
        if (thumbTip.x > thumbIP.x && thumbTip.x > indexMCP.x + 0.02) fingerStates[0] = true;
    }

    const tips = [8, 12, 16, 20];
    const pips = [6, 10, 14, 18];
    const mcps = [5,  9, 13, 17];
    for (let i = 0; i < 4; i++) {
        const tip = landmarks[tips[i]];
        const pip = landmarks[pips[i]];
        const mcp = landmarks[mcps[i]];
        if (tip.y < pip.y && tip.y < mcp.y) fingerStates[i + 1] = true;
    }
    return fingerStates;
}

// ─────────────────────────────────────────────────────────────────────────────
// 15 Extra Signs Detection
// ─────────────────────────────────────────────────────────────────────────────
function detectExtraSigns(states) {
    const [t, i, m, r, p] = states; // Thumb, Index, Middle, Ring, Pinky
    if (t && !i && !m && !r && !p) return "Thumbs Up";
    if (!t && !i && !m && !r && p) return "Pinky Promise";
    if (!t && i && !m && !r && p) return "Rock On";
    if (t && !i && !m && !r && p) return "Shaka / Call Me";
    if (t && i && !m && !r && !p) return "L-Shape";
    if (t && i && m && !r && !p) return "Gun Shape";
    if (!t && !i && m && r && p) return "OK Proxy";
    if (t && i && !m && !r && p) return "Spiderman";
    if (!t && i && !m && r && !p) return "Index + Ring";
    if (!t && !i && !m && r && p) return "Ring + Pinky";
    if (!t && !i && m && r && !p) return "Middle + Ring";
    if (t && !i && m && !r && !p) return "Thumb + Middle";
    if (t && !i && !m && r && !p) return "Thumb + Ring";
    if (!t && !i && !m && !r && !p) return "Fist";
    if (t && i && !m && r && p) return "No Middle";
    return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Reset all canvas-mode transient state (called on gesture change or no-hand)
// ─────────────────────────────────────────────────────────────────────────────
function resetDrawState() {
    wasDrawing        = false;
    currentStroke     = null;
    snapHoldStartTime = null;
    snapAnchorX       = null;
    snapAnchorY       = null;
    snapPreviewShape  = null;
}

function resetDragState() {
    isDragging      = false;
    dragStrokeIndex = -1;
}

// ─────────────────────────────────────────────────────────────────────────────
// Skeleton helper
// ─────────────────────────────────────────────────────────────────────────────
function drawSkeleton(landmarks, color) {
    ctx.save();
    ctx.scale(-1, 1);
    ctx.translate(-canvas.width, 0);
    drawConnectors(ctx, landmarks, HAND_CONNECTIONS, {
        color,
        lineWidth: appMode === "canvas" ? 2 : 4
    });
    drawLandmarks(ctx, landmarks, {
        color:     "#ffffff",
        lineWidth: 1,
        radius:    appMode === "canvas" ? 2 : 4
    });
    ctx.restore();
}

// ─────────────────────────────────────────────────────────────────────────────
// Main results handler
// ─────────────────────────────────────────────────────────────────────────────
hands.onResults(results => {
    // ── Composite frame ───────────────────────────────────────────────────────
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Mirrored camera feed
    ctx.save();
    ctx.scale(-1, 1);
    ctx.translate(-canvas.width, 0);
    ctx.drawImage(results.image, 0, 0, canvas.width, canvas.height);
    ctx.restore();

    // Persistent drawing layer
    if (appMode === "canvas") ctx.drawImage(drawingCanvas, 0, 0);

    // ── Dashboard counters ────────────────────────────────────────────────────
    let totalFingers = 0;
    let handCount    = 0;
    let leftCount    = 0;
    let rightCount   = 0;

    // Reset finger dots
    for (let i = 1; i <= 10; i++) {
        const d = document.getElementById(`dot-${i}`);
        if (d) d.classList.remove("active");
    }

    if (!results.multiHandLandmarks || !results.multiHandedness || results.multiHandLandmarks.length === 0) {
        // No hands — full reset
        resetDrawState();
        resetDragState();
        clearCounter       = 0;
        brushGestureFrames = 0;

        if (appMode === "tracking") {
            fingerCountDisplay.textContent  = 0;
            leftHandCountDisplay.textContent  = 0;
            rightHandCountDisplay.textContent = 0;
            handStatusDisplay.textContent   = "Searching...";
            const extraSignDisplay = document.getElementById("extraSignStatus");
            if (extraSignDisplay) extraSignDisplay.textContent = "None";
        }
        return;
    }

    handCount = results.multiHandLandmarks.length;
    let detectedExtraSign = "None";

    results.multiHandLandmarks.forEach((landmarks, index) => {
        // ── Hand identity ─────────────────────────────────────────────────────
        // rawLabel from MediaPipe is mirrored. We FLIP it for correct display.
        const rawLabel    = results.multiHandedness[index].label; // MediaPipe's label
        // FIX: flip label for correct real-world hand naming
        const displayLabel = rawLabel === "Right" ? "Left" : "Right";
        // isRightHand for COLOR: keep consistent with display (not raw label)
        const isRightHand  = displayLabel === "Right"; // person's actual right hand

        // Color: person's right = cyan, person's left = pink (unchanged visually)
        const color = isRightHand ? "#00f2fe" : "#f472b6";

        // Pass raw label to countFingers so thumb logic matches screen orientation
        const fingerStates = countFingers(landmarks, rawLabel === "Right");
        const count        = fingerStates.filter(Boolean).length;
        totalFingers += count;

        // FIX: accumulate counts under corrected display names
        if (isRightHand) rightCount = count;
        else             leftCount  = count;

        const extraSign = detectExtraSigns(fingerStates);
        if (extraSign) detectedExtraSign = extraSign;

        // ── CANVAS MODE ───────────────────────────────────────────────────────
        if (appMode === "canvas") {

            // ── EXTRA SIGNS ACTIONS ───────────────────────────────────────────
            if (extraSign) {
                const now = Date.now();
                // We need a global variable to track last action time
                if (typeof window.lastExtraActionTime === "undefined") window.lastExtraActionTime = 0;
                
                if (now - window.lastExtraActionTime > 1500) { // 1.5s cooldown
                    window.lastExtraActionTime = now;
                    console.log("Triggered Action for: " + extraSign);
                    
                    if (extraSign === "Thumbs Up") {
                        const link = document.createElement('a');
                        link.download = 'canvas-drawing.png';
                        link.href = drawingCanvas.toDataURL();
                        link.click();
                    } else if (extraSign === "Pinky Promise") {
                        brushColor = "#f472b6"; // Pink
                    } else if (extraSign === "Rock On") {
                        brushColor = "#a855f7"; // Purple
                    } else if (extraSign === "Shaka / Call Me") {
                        brushColor = "#00f2fe"; // Cyan
                    } else if (extraSign === "L-Shape" || extraSign === "Spiderman") {
                        strokes.pop();
                        redrawStrokes();
                    } else if (extraSign === "Gun Shape") {
                        strokes = [];
                        dCtx.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
                    } else if (extraSign === "OK Proxy") {
                        brushColor = "#ffffff"; // White
                    } else if (extraSign === "Middle + Ring") {
                        brushColor = "#ef4444"; // Red
                    } else if (extraSign === "Index + Ring") {
                        brushColor = "#22c55e"; // Green
                    } else if (extraSign === "Ring + Pinky") {
                        brushColor = "#3b82f6"; // Blue
                    } else if (extraSign === "Thumb + Middle") {
                        brushSize = Math.min(40, brushSize + 5);
                        brushSizeSlider.value = Math.round(brushSize);
                        brushSizeValue.textContent = `${Math.round(brushSize)}px`;
                    } else if (extraSign === "Thumb + Ring") {
                        brushSize = Math.max(2, brushSize - 5);
                        brushSizeSlider.value = Math.round(brushSize);
                        brushSizeValue.textContent = `${Math.round(brushSize)}px`;
                    } else if (extraSign === "Fist") {
                        // Toggle sidebar UI
                        document.querySelector('.sidebar').classList.toggle('hidden');
                    } else if (extraSign === "No Middle") {
                        // Random Color
                        brushColor = '#' + Math.floor(Math.random()*16777215).toString(16).padStart(6, '0');
                        // Reset active state of all color dots
                        document.querySelectorAll('.color-dot').forEach(d => d.classList.remove('active'));
                    }
                    
                    // Visual feedback for action
                    ctx.save();
                    ctx.fillStyle = "#fff";
                    ctx.font = "bold 24px Outfit";
                    ctx.textAlign = "center";
                    ctx.fillText(`Action: ${extraSign}`, canvas.width/2, 50);
                    ctx.restore();
                }
            }

            // Index fingertip position on screen (mirrored x)
            const indexTip = landmarks[8];
            const x = (1 - indexTip.x) * canvas.width;
            const y =      indexTip.y   * canvas.height;

            // ── GESTURE: 3 fingers (index+middle+ring, pinky down) → decrease brush
            const isDecrease = fingerStates[1] &&  fingerStates[2] &&  fingerStates[3] &&
                               !fingerStates[4] && !fingerStates[0];

            // ── GESTURE: 4 fingers (index+middle+ring+pinky, thumb down) → increase brush
            const isIncrease = fingerStates[1] &&  fingerStates[2] &&
                               fingerStates[3] &&  fingerStates[4] && !fingerStates[0];

            if (isDecrease || isIncrease) {
                brushGestureFrames++;
                if (brushGestureFrames % BRUSH_GESTURE_INTERVAL === 0) {
                    const step = isIncrease ? 1 : -1;
                    brushSize = Math.min(40, Math.max(2, brushSize + step));
                    brushSizeSlider.value      = Math.round(brushSize);
                    brushSizeValue.textContent = `${Math.round(brushSize)}px`;
                }
                resetDrawState();
                resetDragState();
                clearCounter = 0;

                // Visual: size ring at fingertip
                ctx.save();
                ctx.strokeStyle = isIncrease ? "#22c55e" : "#ef4444";
                ctx.lineWidth   = 2.5;
                ctx.setLineDash([5, 4]);
                ctx.beginPath();
                ctx.arc(x, y, brushSize / 2 + 8, 0, Math.PI * 2);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.fillStyle   = isIncrease ? "#22c55e" : "#ef4444";
                ctx.font        = "bold 12px Outfit";
                ctx.textAlign   = "center";
                ctx.textBaseline= "middle";
                ctx.fillText(isIncrease ? `▲ ${Math.round(brushSize)}px` : `▼ ${Math.round(brushSize)}px`, x, y + brushSize / 2 + 22);
                ctx.restore();

                drawSkeleton(landmarks, color);
                return; // exit this hand's processing
            } else {
                brushGestureFrames = 0;
            }

            // ── GESTURE: 2 fingers (index+middle, ring+pinky down) → drag ────
            const isDragGesture = fingerStates[1] &&  fingerStates[2] &&
                                  !fingerStates[3] && !fingerStates[4];

            if (isDragGesture) {
                resetDrawState();
                clearCounter = 0;

                if (!isDragging) {
                    const hit = getStrokeAtPoint(x, y);
                    if (hit !== -1) {
                        isDragging      = true;
                        dragStrokeIndex = hit;
                        dragStartX      = x;
                        dragStartY      = y;
                    }
                } else {
                    const dx = x - dragStartX;
                    const dy = y - dragStartY;
                    strokes[dragStrokeIndex].points = strokes[dragStrokeIndex].points.map(pt => ({
                        x: pt.x + dx, y: pt.y + dy
                    }));
                    dragStartX = x;
                    dragStartY = y;
                    redrawStrokes();
                }

                // Purple two-finger cursor
                ctx.fillStyle   = "#a855f7";
                ctx.beginPath();
                ctx.arc(x, y, 9, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = "#fff";
                ctx.lineWidth   = 1.5;
                ctx.stroke();

                drawSkeleton(landmarks, color);
                return;
            } else {
                resetDragState();
            }

            // ── GESTURE: All 5 → clear ────────────────────────────────────────
            if (count === 5) {
                clearCounter++;
                if (clearCounter > CLEAR_THRESHOLD) {
                    strokes = [];
                    dCtx.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
                    clearCounter = 0;
                }
                resetDrawState();
                drawSkeleton(landmarks, color);
                return;
            } else {
                clearCounter = 0;
            }

            // ── GESTURE: Index only → draw + shape snap ───────────────────────
            const isWriting = fingerStates[1] && !fingerStates[2] &&
                              !fingerStates[3] && !fingerStates[4];

            if (isWriting) {

                if (!wasDrawing) {
                    // Brand new stroke — create object
                    currentStroke = { color: brushColor, size: brushSize, points: [] };
                    strokes.push(currentStroke);
                    wasDrawing        = true;
                    snapHoldStartTime = null;
                    snapAnchorX       = x;
                    snapAnchorY       = y;
                    snapPreviewShape  = null;
                }

                // Append point
                currentStroke.points.push({ x, y });
                redrawStrokes();

                // ── Shape Snap hold detection ─────────────────────────────────
                const movedFromAnchor = Math.hypot(x - snapAnchorX, y - snapAnchorY);

                if (movedFromAnchor < SNAP_MOVE_THRESHOLD) {
                    // Finger is still — start or continue timer
                    if (snapHoldStartTime === null) {
                        snapHoldStartTime = performance.now();
                    }
                    const elapsed  = performance.now() - snapHoldStartTime;
                    const progress = Math.min(elapsed / SNAP_HOLD_MS, 1);

                    // Update preview shape from entire stroke so far
                    if (currentStroke.points.length >= 8) {
                        snapPreviewShape = detectShape(currentStroke.points);
                    }

                    if (snapPreviewShape) drawSnapPreview(snapPreviewShape, progress);
                    drawHoldTimer(x, y, progress);

                    if (progress >= 1) {
                        // SNAP!
                        applySnapToStroke(snapPreviewShape, brushColor, brushSize);
                        resetDrawState();
                        drawSkeleton(landmarks, color);
                        return;
                    }
                } else {
                    // Finger moved significantly — reset anchor & timer,
                    // but keep drawing the stroke normally
                    snapHoldStartTime = null;
                    snapPreviewShape  = null;
                    snapAnchorX       = x;
                    snapAnchorY       = y;
                }

                // Brush cursor dot
                ctx.fillStyle   = brushColor;
                ctx.beginPath();
                ctx.arc(x, y, brushSize / 2 + 3, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = "#fff";
                ctx.lineWidth   = 1;
                ctx.stroke();

            } else {
                // Finger lifted / wrong gesture → end stroke
                resetDrawState();
            }

        } // end canvas mode

        // ── TRACKING MODE ─────────────────────────────────────────────────────
        drawSkeleton(landmarks, color);

        if (appMode === "tracking") {
            const dotOffset = isRightHand ? 5 : 0;
            fingerStates.forEach((isUp, fIdx) => {
                if (isUp) {
                    const dot = document.getElementById(`dot-${dotOffset + fIdx + 1}`);
                    if (dot) dot.classList.add("active");
                }
            });

            // Label near wrist — use corrected displayLabel
            const wrist = landmarks[0];
            const wx = (1 - wrist.x) * canvas.width;
            const wy =      wrist.y   * canvas.height;
            ctx.fillStyle  = color;
            ctx.font       = "bold 16px Outfit";
            ctx.textAlign  = "center";
            ctx.fillText(`${displayLabel} Hand: ${count}`, wx, wy + 40);
        }
    });

    // ── Dashboard update ──────────────────────────────────────────────────────
    if (appMode === "tracking") {
        fingerCountDisplay.textContent    = totalFingers;
        leftHandCountDisplay.textContent  = leftCount;
        rightHandCountDisplay.textContent = rightCount;
        handStatusDisplay.textContent     = handCount > 0
            ? `${handCount} Hand${handCount > 1 ? "s" : ""} Tracked`
            : "Searching...";
        
        const extraSignDisplay = document.getElementById("extraSignStatus");
        if (extraSignDisplay) extraSignDisplay.textContent = detectedExtraSign;
    }
});

// ─────────────────────────────────────────────────────────────────────────────
// Camera lifecycle
// ─────────────────────────────────────────────────────────────────────────────
let cameraStream = null;

const camera = new Camera(video, {
    onFrame: async () => { await hands.send({ image: video }); },
    width: 1280, height: 720
});

async function stopCamera() {
    if (cameraStream) {
        cameraStream.getTracks().forEach(t => t.stop());
        cameraStream = null;
    }
    video.srcObject = null;
}

async function startApp(mode) {
    permissionError.classList.add("hidden");
    try {
        const activeBtn = mode === "tracking" ? startBtn : canvasBtn;
        const orig = activeBtn.innerHTML;
        activeBtn.disabled = true;
        activeBtn.innerHTML = '<i data-lucide="loader"></i> INITIALIZING...';
        lucide.createIcons();

        try {
            cameraStream = await navigator.mediaDevices.getUserMedia({ video: true });
            cameraStream.getTracks().forEach(t => t.stop());
        } catch { throw new Error("Permission Denied"); }

        await camera.start();
        cameraStream = video.srcObject;

        appMode = mode;
        landingPage.classList.add("hidden");
        backBtn.classList.remove("hidden");

        if (mode === "canvas") {
            canvasControls.classList.remove("hidden");
            trackingControls.classList.add("hidden");
            statsOverlay.classList.add("hidden");
            fingerIndicator.classList.add("hidden");
            hands.setOptions({ maxNumHands: 1 });
        } else {
            canvasControls.classList.add("hidden");
            trackingControls.classList.remove("hidden");
            statsOverlay.classList.remove("hidden");
            fingerIndicator.classList.remove("hidden");
            hands.setOptions({ maxNumHands: 2 });
        }

        activeBtn.disabled = false;
        activeBtn.innerHTML = orig;
        lucide.createIcons();

    } catch (err) {
        console.error("Camera Error:", err);
        permissionError.classList.remove("hidden");
        startBtn.disabled  = false;
        canvasBtn.disabled = false;
        startBtn.innerHTML  = '<i data-lucide="play"></i> START TRACKING';
        canvasBtn.innerHTML = '<i data-lucide="pencil"></i> AIR CANVAS';
        lucide.createIcons();
    }
}

backBtn.addEventListener("click", async () => {
    await stopCamera();
    landingPage.classList.remove("hidden");
    backBtn.classList.add("hidden");
    canvasControls.classList.add("hidden");
    trackingControls.classList.add("hidden");
    statsOverlay.classList.add("hidden");
    fingerIndicator.classList.add("hidden");
    appMode = "tracking";
});

startBtn.addEventListener("click",  () => startApp("tracking"));
canvasBtn.addEventListener("click", () => startApp("canvas"));

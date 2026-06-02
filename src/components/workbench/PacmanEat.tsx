"use client";

import { useEffect, useMemo, useRef } from "react";

import type { DetectionResult } from "@/types/detection";

interface PacmanEatProps {
  image: HTMLImageElement | null;
  result: DetectionResult | null;
  maxWidth?: number;
  maxHeight?: number;
  /** Fires when the chomp run finishes (Pac-Man exits the frame). */
  onDone?: () => void;
}

const SPEED_PX_PER_SEC = 320;
const MIN_DURATION_MS = 1800;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

interface Pt {
  x: number;
  y: number;
}

/**
 * Playful reveal: Pac-Man threads a right-angled (Manhattan) path through every
 * detected calibration target, and each one is cut clean out of the image as he
 * bites into it — leaving a transparent hole where the chart was.
 *
 * A single canvas holds the image; as Pac-Man enters a box we `clearRect` that
 * rectangle, so the card background shows through the cut-out. He travels
 * horizontally to each box's column, turns 90° to run through it, then carries
 * on to the next — rotating to face his heading.
 */
export function PacmanEat({
  image,
  result,
  maxWidth = 800,
  maxHeight = 600,
  onDone,
}: PacmanEatProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pacRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<number>(0);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  const { displayWidth, displayHeight, scale } = useMemo(() => {
    if (!image) return { displayWidth: 0, displayHeight: 0, scale: 1 };
    const s = Math.min(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight, 1);
    return {
      displayWidth: Math.round(image.naturalWidth * s),
      displayHeight: Math.round(image.naturalHeight * s),
      scale: s,
    };
  }, [image, maxWidth, maxHeight]);

  const pacSize = Math.max(56, Math.round(displayHeight * 0.28));

  // Boxes in display coordinates, left → right.
  const boxes = useMemo<Box[]>(() => {
    return (result?.detections ?? [])
      .map((d) => {
        const x = d.bbox.x * scale;
        const y = d.bbox.y * scale;
        const w = d.bbox.width * scale;
        const h = d.bbox.height * scale;
        return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
      })
      .filter((b) => b.w > 0 && b.h > 0)
      .sort((a, b) => a.cx - b.cx);
  }, [result, scale]);

  // Right-angled waypoint path: enter from the left at the first box's row, then
  // for each box move horizontally to its column and vertically through it.
  const path = useMemo<Pt[]>(() => {
    const startY = boxes[0]?.cy ?? displayHeight / 2;
    const pts: Pt[] = [{ x: -pacSize, y: startY }];
    let cur: Pt = pts[0];
    for (const b of boxes) {
      if (b.cx !== cur.x) pts.push({ x: b.cx, y: cur.y }); // horizontal run
      pts.push({ x: b.cx, y: b.cy }); // turn 90°, run through the box
      cur = { x: b.cx, y: b.cy };
    }
    pts.push({ x: displayWidth + pacSize, y: cur.y }); // exit right
    return pts;
  }, [boxes, displayWidth, displayHeight, pacSize]);

  // Draw both layers, then run the animation imperatively (no per-frame React
  // state — Pac-Man's transform and the hole-punching are direct DOM writes).
  useEffect(() => {
    const canvas = canvasRef.current;
    const pac = pacRef.current;
    if (!canvas || !pac || !image || displayWidth === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    canvas.width = displayWidth;
    canvas.height = displayHeight;
    ctx.drawImage(image, 0, 0, displayWidth, displayHeight);

    // A yellow pellet at each box centre — eaten (cleared) along with its box.
    const dotR = Math.max(4, pacSize * 0.12);
    for (const b of boxes) {
      ctx.beginPath();
      ctx.arc(b.cx, b.cy, dotR, 0, Math.PI * 2);
      ctx.fillStyle = "#fde047";
      ctx.fill();
    }

    // Cumulative segment table for distance → position lookup.
    const segs = path.slice(1).map((b, i) => {
      const a = path[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      return { a, b, len };
    });
    const totalLen = segs.reduce((s, seg) => s + seg.len, 0);
    const duration = Math.max(MIN_DURATION_MS, (totalLen / SPEED_PX_PER_SEC) * 1000);

    const eaten = new Set<number>();
    let startTs = 0;

    const posAt = (d: number) => {
      let acc = 0;
      for (const seg of segs) {
        if (seg.len === 0) continue;
        if (d <= acc + seg.len) {
          const t = (d - acc) / seg.len;
          return {
            x: seg.a.x + t * (seg.b.x - seg.a.x),
            y: seg.a.y + t * (seg.b.y - seg.a.y),
            angle: (Math.atan2(seg.b.y - seg.a.y, seg.b.x - seg.a.x) * 180) / Math.PI,
          };
        }
        acc += seg.len;
      }
      const last = segs[segs.length - 1];
      return {
        x: last.b.x,
        y: last.b.y,
        angle: (Math.atan2(last.b.y - last.a.y, last.b.x - last.a.x) * 180) / Math.PI,
      };
    };

    const step = (ts: number) => {
      if (!startTs) startTs = ts;
      const p = Math.min(1, (ts - startTs) / duration);
      const pos = posAt(p * totalLen);

      pac.style.transform =
        `translate(${pos.x - pacSize / 2}px, ${pos.y - pacSize / 2}px) rotate(${pos.angle}deg)`;

      // Bite out any box Pac-Man's mouth has entered.
      boxes.forEach((b, i) => {
        if (eaten.has(i)) return;
        if (pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h) {
          eaten.add(i);
          ctx.clearRect(b.x - 1, b.y - 1, b.w + 2, b.h + 2);
        }
      });

      if (p < 1) {
        frameRef.current = requestAnimationFrame(step);
      } else {
        pac.style.display = "none";
        onDoneRef.current?.();
      }
    };

    frameRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frameRef.current);
  }, [image, boxes, path, displayWidth, displayHeight, pacSize]);

  if (!image || displayWidth === 0) return null;

  return (
    <div
      className="relative inline-block select-none"
      style={{ width: displayWidth, height: displayHeight }}
    >
      {/* The image; each box is cleared to a transparent hole as it's eaten. */}
      <canvas ref={canvasRef} className="absolute inset-0 rounded-lg shadow-lg" />

      {/* Pac-Man. Faces +x by default; rotated to its heading each frame. */}
      <div
        ref={pacRef}
        className="absolute top-0 left-0"
        style={{ width: pacSize, height: pacSize, transformOrigin: "center" }}
      >
        <svg viewBox="0 0 100 100" width={pacSize} height={pacSize} aria-hidden>
          <path fill="#fde047" d="M50,50 L95,28 A50,50 0 1,0 95,72 Z">
            <animate
              attributeName="d"
              dur="0.32s"
              repeatCount="indefinite"
              values="
                M50,50 L95,28 A50,50 0 1,0 95,72 Z;
                M50,50 L98,48 A50,50 0 1,0 98,52 Z;
                M50,50 L95,28 A50,50 0 1,0 95,72 Z"
            />
          </path>
        </svg>
      </div>
    </div>
  );
}

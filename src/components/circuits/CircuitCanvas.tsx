import React, { useEffect, useRef } from 'react';
import {
  CircuitState,
  isLoopClosed,
  getBulbBrightness,
  WIRE_LENGTH,
} from './physics';

interface Props {
  state: CircuitState;
  onToggleSwitch: (name: 'switchA' | 'switchB') => void;
  onToggleJumper: () => void;
}

const LOOP = {
  left: 140,
  right: 660,
  top: 110,
  bottom: 370,
  width: 520,
  height: 260,
};

function getCanvasCoords(perimeterFraction: number) {
  const total = 2 * (LOOP.width + LOOP.height);
  let distance = (perimeterFraction % 1.0) * total;

  if (distance < LOOP.width) {
    return { x: LOOP.left + distance, y: LOOP.top, orientation: 'horizontal' };
  }
  distance -= LOOP.width;

  if (distance < LOOP.height) {
    return { x: LOOP.right, y: LOOP.top + distance, orientation: 'vertical' };
  }
  distance -= LOOP.height;

  if (distance < LOOP.width) {
    return { x: LOOP.right - distance, y: LOOP.bottom, orientation: 'horizontal' };
  }
  distance -= LOOP.width;

  return { x: LOOP.left, y: LOOP.bottom - distance, orientation: 'vertical' };
}

const HIT_ZONES = {
  switchA: { x: 300 - 30, y: 110 - 25, width: 60, height: 50 },
  switchB: { x: 300 - 30, y: 370 - 25, width: 60, height: 50 },
  jumper:  { x: 490 - 30, y: 370 - 25, width: 60, height: 50 },
};

export const CircuitCanvas: React.FC<Props> = ({
  state,
  onToggleSwitch,
  onToggleJumper,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Canvas click handler
  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = 800 / rect.width;
    const scaleY = 480 / rect.height;
    const clickX = (e.clientX - rect.left) * scaleX;
    const clickY = (e.clientY - rect.top) * scaleY;

    // Check Switch A
    if (
      clickX >= HIT_ZONES.switchA.x &&
      clickX <= HIT_ZONES.switchA.x + HIT_ZONES.switchA.width &&
      clickY >= HIT_ZONES.switchA.y &&
      clickY <= HIT_ZONES.switchA.y + HIT_ZONES.switchA.height
    ) {
      onToggleSwitch('switchA');
      return;
    }

    // Check Switch B
    if (
      clickX >= HIT_ZONES.switchB.x &&
      clickX <= HIT_ZONES.switchB.x + HIT_ZONES.switchB.width &&
      clickY >= HIT_ZONES.switchB.y &&
      clickY <= HIT_ZONES.switchB.y + HIT_ZONES.switchB.height
    ) {
      onToggleSwitch('switchB');
      return;
    }

    // Check Jumper in Stage 4
    if (
      state.stage === 4 &&
      clickX >= HIT_ZONES.jumper.x &&
      clickX <= HIT_ZONES.jumper.x + HIT_ZONES.jumper.width &&
      clickY >= HIT_ZONES.jumper.y &&
      clickY <= HIT_ZONES.jumper.y + HIT_ZONES.jumper.height
    ) {
      onToggleJumper();
      return;
    }
  };

  // Render loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Clear background
    ctx.clearRect(0, 0, 800, 480);
    ctx.fillStyle = '#0b1120'; // Sleek dark slate
    ctx.fillRect(0, 0, 800, 480);

    // Subtle grid pattern
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.lineWidth = 1;
    for (let x = 0; x < 800; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 480);
      ctx.stroke();
    }
    for (let y = 0; y < 480; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(800, y);
      ctx.stroke();
    }

    // 1. Draw Wire Conduit
    ctx.save();
    ctx.lineWidth = 20;
    ctx.strokeStyle = '#1e293b';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeRect(LOOP.left, LOOP.top, LOOP.width, LOOP.height);

    // Inner copper channel
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#c27845'; // Copper tone
    ctx.strokeRect(LOOP.left, LOOP.top, LOOP.width, LOOP.height);

    // Clear gaps for components
    // Battery gap
    ctx.clearRect(LOOP.left - 14, 200, 28, 80);
    ctx.fillStyle = '#0b1120';
    ctx.fillRect(LOOP.left - 14, 200, 28, 80);

    // Switch A gap
    ctx.fillRect(280, LOOP.top - 14, 40, 28);

    // Switch B gap
    ctx.fillRect(280, LOOP.bottom - 14, 40, 28);

    // Bulb gaps
    if (!state.hasBulb2) {
      ctx.fillRect(LOOP.right - 14, 210, 28, 60);
    } else {
      ctx.fillRect(LOOP.right - 14, 150, 28, 60);
      ctx.fillRect(LOOP.right - 14, 270, 28, 60);
    }

    // Jumper gap (Stage 4)
    if (state.stage === 4 && !state.jumperConnected) {
      ctx.fillRect(470, LOOP.bottom - 14, 40, 28);
    }
    ctx.restore();

    // 2. Draw Charges
    ctx.save();
    state.charges.forEach((charge) => {
      const frac = charge.pos / WIRE_LENGTH;
      const pt = getCanvasCoords(frac);

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4.8, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8'; // Glowing sky-blue electron
      ctx.shadowColor = '#0284c7';
      ctx.shadowBlur = 6;
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 7px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('-', pt.x, pt.y);
    });
    ctx.restore();

    // 3. Draw Battery
    ctx.save();
    const bx = LOOP.left;
    const by = 240;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(bx - 22, by - 36, 44, 72);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.strokeRect(bx - 22, by - 36, 44, 72);

    // Positive terminal (top, red)
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(bx - 10, by - 44, 20, 8);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('+', bx, by - 37);

    // Negative terminal (bottom, dark blue)
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(bx - 10, by + 36, 20, 8);
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('-', bx, by + 43);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('9V', bx, by + 4);
    ctx.restore();

    // 4. Draw Knife Switches
    const drawSwitch = (x: number, y: number, isClosed: boolean, label: string) => {
      ctx.save();
      // Contact posts
      ctx.fillStyle = '#94a3b8';
      ctx.beginPath();
      ctx.arc(x - 18, y, 6, 0, Math.PI * 2);
      ctx.arc(x + 18, y, 6, 0, Math.PI * 2);
      ctx.fill();

      // Knife blade
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      if (isClosed) {
        ctx.strokeStyle = '#22c55e'; // Green closed blade
        ctx.beginPath();
        ctx.moveTo(x - 18, y);
        ctx.lineTo(x + 18, y);
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#ef4444'; // Red open blade
        ctx.beginPath();
        ctx.moveTo(x - 18, y);
        ctx.lineTo(x + 12, y - 22);
        ctx.stroke();
      }

      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'center';
      const labelY = y > 240 ? y + 26 : y - 20;
      ctx.fillText(`${label} [${isClosed ? 'CLOSED' : 'OPEN'}]`, x, labelY);
      ctx.restore();
    };

    drawSwitch(300, LOOP.top, state.switchA, 'Switch A');
    drawSwitch(300, LOOP.bottom, state.switchB, 'Switch B (Return)');

    // 5. Draw Bulbs
    const drawBulb = (x: number, y: number, id: number, label: string) => {
      const closed = isLoopClosed(state);
      const brightness = getBulbBrightness(state, id);

      ctx.save();
      if (closed && brightness > 0) {
        const radial = ctx.createRadialGradient(x, y, 6, x, y, 60 * brightness);
        radial.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
        radial.addColorStop(0.4, 'rgba(245, 158, 11, 0.4)');
        radial.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = radial;
        ctx.beginPath();
        ctx.arc(x, y, 60 * brightness, 0, Math.PI * 2);
        ctx.fill();
      }

      // Glass dome
      ctx.beginPath();
      ctx.arc(x, y, 22, 0, Math.PI * 2);
      ctx.fillStyle = closed && brightness > 0 ? 'rgba(254, 249, 195, 0.9)' : 'rgba(30, 41, 59, 0.6)';
      ctx.fill();
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Filament
      ctx.beginPath();
      ctx.moveTo(x - 8, y + 8);
      ctx.lineTo(x - 4, y - 6);
      ctx.lineTo(x, y - 10);
      ctx.lineTo(x + 4, y - 6);
      ctx.lineTo(x + 8, y + 8);
      ctx.strokeStyle = closed && brightness > 0 ? '#eab308' : '#475569';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(label, x + 30, y + 4);
      ctx.restore();
    };

    if (!state.hasBulb2) {
      drawBulb(LOOP.right, 240, 1, 'Light Bulb');
    } else {
      drawBulb(LOOP.right, 180, 1, 'Bulb 1');
      drawBulb(LOOP.right, 300, 2, 'Bulb 2');
    }

    // 6. Draw Flow Meters
    const drawMeter = (x: number, y: number, label: string, rate: number) => {
      ctx.save();
      ctx.fillStyle = '#030712';
      ctx.fillRect(x - 40, y - 18, 80, 36);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - 40, y - 18, 80, 36);

      ctx.fillStyle = '#38bdf8';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(label, x, y - 4);
      ctx.fillText(`${rate} chg/s`, x, y + 10);
      ctx.restore();
    };

    drawMeter(470, LOOP.top, 'Meter 1 (In)', state.meter1Rate);
    drawMeter(470, LOOP.bottom, 'Meter 2 (Out)', state.meter2Rate);

    // 7. Draw Jumper Wire in Stage 4
    if (state.stage === 4) {
      const jx = 490;
      const jy = LOOP.bottom;
      ctx.save();
      ctx.fillStyle = '#64748b';
      ctx.beginPath();
      ctx.arc(jx - 20, jy, 5, 0, Math.PI * 2);
      ctx.arc(jx + 20, jy, 5, 0, Math.PI * 2);
      ctx.fill();

      if (state.jumperConnected) {
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(jx - 20, jy);
        ctx.quadraticCurveTo(jx, jy + 25, jx + 20, jy);
        ctx.stroke();

        ctx.fillStyle = '#4ade80';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Jumper Connected', jx, jy + 42);
      } else {
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(jx - 20, jy);
        ctx.quadraticCurveTo(jx, jy + 25, jx + 20, jy);
        ctx.stroke();

        ctx.fillStyle = '#f87171';
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Gap (Click to Connect)', jx, jy + 42);
      }
      ctx.restore();
    }

    // 8. Draw Microscope Lens if Active
    if (state.magnifierActive) {
      const mx = 380;
      const my = LOOP.top;
      const radius = 64;

      ctx.save();
      ctx.save();
      ctx.beginPath();
      ctx.arc(mx, my, radius, 0, Math.PI * 2);
      ctx.clip();

      // Magnified background
      ctx.fillStyle = '#451a03'; // Warm copper lattice background
      ctx.fillRect(mx - radius, my - radius, radius * 2, radius * 2);

      // Copper lattice atoms
      ctx.fillStyle = '#9a3412';
      for (let gx = -radius; gx <= radius; gx += 20) {
        for (let gy = -radius; gy <= radius; gy += 20) {
          ctx.beginPath();
          ctx.arc(mx + gx, my + gy, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Magnified mobile charges
      const closed = isLoopClosed(state);
      const jitterMag = closed ? 2 : 5;
      ctx.fillStyle = '#38bdf8';

      for (let i = 0; i < 7; i++) {
        const cx = mx - 45 + i * 15;
        const cy = my + Math.sin(state.simTime * 14 + i * 1.5) * jitterMag;
        ctx.beginPath();
        ctx.arc(cx, cy, 7, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('-', cx, cy);
        ctx.fillStyle = '#38bdf8';
      }
      ctx.restore();

      // Rim
      ctx.beginPath();
      ctx.arc(mx, my, radius, 0, Math.PI * 2);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 4;
      ctx.stroke();

      // Handle
      ctx.beginPath();
      ctx.moveTo(mx + radius * 0.7, my + radius * 0.7);
      ctx.lineTo(mx + radius * 1.4, my + radius * 1.4);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Zoom: Inside Copper Wire', mx, my - radius - 8);
      ctx.restore();
    }
  }, [state]);

  return (
    <div className="relative w-full rounded-2xl border border-slate-700/60 bg-[#0b1120] overflow-hidden shadow-2xl">
      <canvas
        ref={canvasRef}
        width={800}
        height={480}
        onClick={handleCanvasClick}
        className="w-full h-auto aspect-[800/480] cursor-pointer block select-none"
        aria-label="Interactive electric circuit diagram"
      />
    </div>
  );
};

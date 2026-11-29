export function assignmentColors(index: number) {
  const hue = Math.round((246 + index * 137.508) % 360);
  return {
    background: `hsl(${hue} 85% 96%)`,
    border: `hsl(${hue} 72% 84%)`,
    dot: `hsl(${hue} 70% 55%)`,
    text: `hsl(${hue} 62% 34%)`,
  };
}

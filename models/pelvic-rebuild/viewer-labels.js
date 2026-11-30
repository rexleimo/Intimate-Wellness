import * as THREE from "three";

// Coordinates are authored anatomical landmarks in millimetres, not screen decorations.
const definitions = {
  front: [
    ["宫底", [0, 55, 108], "left", 0.12],
    ["输卵管", [44, 30, 119], "left", 0.26],
    ["卵巢", [45, 14, 103], "left", 0.43],
    ["宫腔", [-7, 37, 107], "right", 0.23],
    ["宫颈", [-6, -10, 79], "right", 0.52],
    ["阴道皱襞", [-9, -14, 35], "right", 0.78],
  ],
  section: [
    ["骶骨", [0, -81, 115], "right", 0.15],
    ["直肠", [0, -55, 78], "right", 0.39],
    ["阴道", [0, -12, 38], "right", 0.73],
    ["子宫体", [0, 37, 108], "left", 0.19],
    ["膀胱", [0, 27, 60], "left", 0.46],
    ["耻骨联合", [0, 52, 44], "left", 0.66],
    ["尿道", [0, 23, 6], "left", 0.87],
  ],
};

export function createLabels(container) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("anatomy-labels");
  svg.setAttribute("aria-hidden", "true");
  container.append(svg);
  return function update(camera, view, opened, neighbors) {
    const width = container.clientWidth, height = container.clientHeight;
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.replaceChildren();
    if (width < 560 || !definitions[view]) return;
    for (const [name, location, side, fraction] of definitions[view]) {
      if (view === "front" && !opened && ["宫腔", "宫颈", "阴道皱襞"].includes(name)) continue;
      if (view === "section" && !neighbors && ["膀胱", "直肠", "尿道", "骶骨", "耻骨联合"].includes(name)) continue;
      const [x, y, z] = location;
      const projected = new THREE.Vector3(x, z, -y).project(camera);
      const px = (projected.x + 1) * width / 2, py = (1 - projected.y) * height / 2;
      const lx = side === "left" ? width * 0.13 : width * 0.82;
      const ly = fraction * height;
      const elbow = side === "left" ? lx + 50 : lx - 20;
      for (const [tag, attributes, text] of [
        ["path", { d: `M${px},${py} L${elbow},${ly} L${lx},${ly}` }],
        ["circle", { cx: px, cy: py, r: 2 }],
        ["text", { x: lx, y: ly - 7 }, name],
      ]) {
        const element = document.createElementNS(svg.namespaceURI, tag);
        for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
        if (text) element.textContent = text;
        svg.append(element);
      }
    }
  };
}

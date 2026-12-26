/**
 * 纯 TS MusicXML 视窗切片器（零 Vue / OSMD 依赖）
 * 专用于 40+ 小节长难曲目展开大谱架分窗渲染时，按 [fromMeasure, toMeasure] 裁剪 XML，
 * 将 2MB+ 整曲精简为仅含当前视窗 ~24 小节的轻量化 XML，并在首小节自动继承前序调号、拍号、divisions 与双谱表谱号。
 */

function findDirectChild(parent: Element, tagName: string): Element | null {
  for (let i = 0; i < parent.children.length; i++) {
    if (parent.children[i].tagName === tagName) {
      return parent.children[i];
    }
  }
  return null;
}

function getDirectChildren(parent: Element, tagName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    if (parent.children[i].tagName === tagName) {
      out.push(parent.children[i]);
    }
  }
  return out;
}

const ATTR_ORDER = ['divisions', 'key', 'time', 'staves', 'instruments', 'clef'];

function insertAttributeInOrder(attrEl: Element, newNode: Element): void {
  const rank = ATTR_ORDER.indexOf(newNode.tagName);
  if (rank >= 0) {
    for (let i = 0; i < attrEl.children.length; i++) {
      const childRank = ATTR_ORDER.indexOf(attrEl.children[i].tagName);
      if (childRank > rank) {
        attrEl.insertBefore(newNode, attrEl.children[i]);
        return;
      }
    }
  }
  attrEl.appendChild(newNode);
}

/**
 * 将 MusicXML 按 1-based 小节范围 [fromMeasure, toMeasure] 切片，返回可直接喂给 OSMD / parseMusicXml 的标准 MusicXML 字符串。
 */
export function sliceMusicXmlToMeasureRange(
  musicXml: string,
  fromMeasure: number,
  toMeasure: number
): string {
  const startM = Math.max(1, Math.floor(fromMeasure));
  const endM = Math.max(startM, Math.floor(toMeasure));

  const parser = new DOMParser();
  const doc = parser.parseFromString(musicXml, 'application/xml');
  if (doc.querySelector('parsererror')) {
    return musicXml;
  }

  const scoreRoot = doc.querySelector('score-partwise');
  if (!scoreRoot) {
    return musicXml;
  }

  const parts = getDirectChildren(scoreRoot, 'part');
  if (parts.length === 0) {
    return musicXml;
  }

  for (const partEl of parts) {
    const measures = getDirectChildren(partEl, 'measure');
    if (measures.length === 0) continue;

    const clampedStartIdx = Math.min(measures.length - 1, Math.max(0, startM - 1));
    const clampedEndIdx = Math.min(measures.length - 1, Math.max(clampedStartIdx, endM - 1));

    // 若请求已经覆盖全曲，无需切片
    if (clampedStartIdx === 0 && clampedEndIdx === measures.length - 1) {
      continue;
    }

    // 扫描第 1 .. fromMeasure - 1 小节末尾生效的 divisions / key / time / staves / clefs
    let activeDivisions: Element | null = null;
    let activeKey: Element | null = null;
    let activeTime: Element | null = null;
    let activeStaves: Element | null = null;
    const activeClefs = new Map<string, Element>();

    for (let i = 0; i < clampedStartIdx; i++) {
      const attrs = getDirectChildren(measures[i], 'attributes');
      for (const attr of attrs) {
        const div = findDirectChild(attr, 'divisions');
        if (div) activeDivisions = div;
        const key = findDirectChild(attr, 'key');
        if (key) activeKey = key;
        const time = findDirectChild(attr, 'time');
        if (time) activeTime = time;
        const staves = findDirectChild(attr, 'staves');
        if (staves) activeStaves = staves;
        const clefs = getDirectChildren(attr, 'clef');
        for (const clef of clefs) {
          const clefNum = clef.getAttribute('number') || '1';
          activeClefs.set(clefNum, clef);
        }
      }
    }

    // 将继承属性注入切片后首小节（仅补齐首小节自身未重新声明的属性，严格保留原谱已有变化）
    if (clampedStartIdx > 0) {
      const firstKeptMeasure = measures[clampedStartIdx];
      let firstAttr = findDirectChild(firstKeptMeasure, 'attributes');
      if (!firstAttr) {
        firstAttr = doc.createElement('attributes');
        firstKeptMeasure.insertBefore(firstAttr, firstKeptMeasure.firstChild);
      }

      const existingDiv = findDirectChild(firstAttr, 'divisions');
      const existingKey = findDirectChild(firstAttr, 'key');
      const existingTime = findDirectChild(firstAttr, 'time');
      const existingStaves = findDirectChild(firstAttr, 'staves');
      const existingClefs = getDirectChildren(firstAttr, 'clef');
      const existingClefNums = new Set(
        existingClefs.map((c) => c.getAttribute('number') || '1')
      );

      // 按 MusicXML DTD 规范顺序插回前序继承节点：<divisions> -> <key> -> <time> -> <staves> -> <clef>
      if (!existingDiv && activeDivisions) {
        insertAttributeInOrder(firstAttr, activeDivisions.cloneNode(true) as Element);
      }
      if (!existingKey && activeKey) {
        insertAttributeInOrder(firstAttr, activeKey.cloneNode(true) as Element);
      }
      if (!existingTime && activeTime) {
        insertAttributeInOrder(firstAttr, activeTime.cloneNode(true) as Element);
      }
      if (!existingStaves && activeStaves) {
        insertAttributeInOrder(firstAttr, activeStaves.cloneNode(true) as Element);
      }

      if (activeClefs.size > 0) {
        const sortedClefEntries = Array.from(activeClefs.entries()).sort((a, b) =>
          a[0].localeCompare(b[0])
        );
        for (const [clefNum, clefNode] of sortedClefEntries) {
          if (!existingClefNums.has(clefNum)) {
            insertAttributeInOrder(firstAttr, clefNode.cloneNode(true) as Element);
          }
        }
      }
    }

    // 删除范围之外的所有 <measure>
    for (let i = 0; i < measures.length; i++) {
      if (i < clampedStartIdx || i > clampedEndIdx) {
        partEl.removeChild(measures[i]);
      }
    }
  }

  return new XMLSerializer().serializeToString(doc);
}

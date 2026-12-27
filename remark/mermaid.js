// The graphs without fumadocs-core's remarkMdxMermaid: for check --render, which draws the pages without Fumadocs, and
// for withFortran, where a later fumadocs-core has no such plugin. Not an entry point of the package.

/** A remark plugin that does as fumadocs-core's: each ```mermaid block with text becomes <Mermaid chart="…" />. */
export function remarkMermaid() {
  const visit = (node) => {
    if (!Array.isArray(node.children)) return;
    node.children = node.children.map((child) => (child.type === 'code' && child.lang === 'mermaid' && child.value
      ? {
        type: 'mdxJsxFlowElement',
        name: 'Mermaid',
        attributes: [{ type: 'mdxJsxAttribute', name: 'chart', value: child.value.trim() }],
        children: [],
      }
      : child));
    node.children.forEach(visit);
  };
  return visit;
}

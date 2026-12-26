// Minimal scene nodes for the SVG-only backend. No DOM or native canvas required.
class Node {
  children: Node[] = [];
  [key: string]: any;
  constructor(
    public tag: string,
    props = {},
  ) {
    this.set(props);
  }
  set(props: object) {
    Object.assign(this, props);
  }
  add(child: Node) {
    this.children.push(child);
  }
}
const shape = (tag: string) =>
  class extends Node {
    constructor(p?: object) {
      super(tag, p);
    }
  };
export const Group = shape("Group"),
  Line = shape("Line"),
  Path = shape("Path"),
  Text = shape("Text"),
  Rect = shape("Rect"),
  Ellipse = shape("Ellipse"),
  Image = shape("Image");

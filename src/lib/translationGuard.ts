/**
 * Browser page translation (Chrome, Samsung Internet, MIUI, Google app) replaces text nodes with <font> wrappers.
 * React then tries to remove or insert next to a node that is no longer where it expects and throws
 * "Failed to execute 'insertBefore' on 'Node'". These guards make React tolerate that instead of crashing.
 * Known workaround: https://github.com/facebook/react/issues/11538
 */
export function installTranslationGuard(): void {
  if (typeof Node === 'undefined' || (Node.prototype as { __mspGuard?: boolean }).__mspGuard) return
  ;(Node.prototype as { __mspGuard?: boolean }).__mspGuard = true
  const originalRemoveChild = Node.prototype.removeChild
  Node.prototype.removeChild = function <T extends Node>(this: Node, child: T): T {
    if (child.parentNode !== this) return child
    return originalRemoveChild.call(this, child) as T
  }
  const originalInsertBefore = Node.prototype.insertBefore
  Node.prototype.insertBefore = function <T extends Node>(this: Node, newNode: T, referenceNode: Node | null): T {
    if (referenceNode && referenceNode.parentNode !== this) return newNode
    return originalInsertBefore.call(this, newNode, referenceNode) as T
  }
}

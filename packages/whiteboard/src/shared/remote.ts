/** What the whiteboard's host side does for its clients (`ctx.remote.service('whiteboard')`). */
export interface WhiteboardRemoteApi {
  /**
   * The bytes of an image on the web that a card shows. A page may show
   * another site's image but not read it, which drawing it on the GPU and into
   * an exported picture takes; the host may.
   */
  webImage(url: string): Promise<{ contentType: string | null; body: Uint8Array }>
}

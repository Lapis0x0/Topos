import { Service, type Context } from '@topos/cordis'
import { AnnotationPrefs } from '../stores/annotationPrefs.ts'
import { AnnotationStores } from '../stores/annotationStore.ts'
import { BoardCameras } from '../stores/boardCameras.ts'
import { BoardDocuments } from '../stores/boardDocuments.ts'
import { BoardFiles, type BoardFile } from '../stores/boardFiles.ts'
import { MinimapPrefs } from '../stores/minimapPrefs.ts'
import { OpenBoards } from '../stores/openBoards.ts'
import { PictureStore, type PictureStores } from '../stores/pictureStore.ts'
import { ReaderPanelPrefs } from '../stores/readerPanelPrefs.ts'
import { RemoteImages } from '../stores/remoteImages.ts'
import type { BoardHost, BoardViewContext } from '../platform/types.ts'
import { WhiteboardCanvas } from '../ui/canvas.ts'
import { PendingBoard } from './pending-board.ts'
import { createBoardHost } from './platform/host.ts'

declare module '@topos/cordis' {
  interface Context {
    whiteboard: Whiteboard
  }
}

/**
 * The whiteboard service (`ctx.whiteboard`): what the boards of one client share: the application
 * as they see it, the board files in memory, and what is remembered between
 * openings.
 */
export class Whiteboard extends Service {
  static inject = [
    'actions',
    'dialogs',
    'fs',
    'i18n',
    'markdown',
    'markdownFiles',
    'notifications',
    'pendingEdits',
    'remote',
    'vault',
    'vaultOps',
    'workspace',
  ]

  readonly host: BoardHost
  readonly files: BoardFiles
  readonly open = new OpenBoards()
  readonly annotations: AnnotationStores
  private readonly documents: BoardDocuments
  private readonly remoteImages: RemoteImages
  private readonly readerPanel: ReaderPanelPrefs
  private readonly annotationPrefs: AnnotationPrefs
  private readonly minimap: MinimapPrefs
  private readonly cameras: BoardCameras
  private readonly pictures: PictureStores
  private loaded = false

  constructor(ctx: Context) {
    super(ctx, 'whiteboard')
    const report = this.report
    this.host = createBoardHost(ctx)
    const { deviceLocal, synchronized } = this.host.privateStorage
    this.files = new BoardFiles(this.host, report)
    this.documents = new BoardDocuments(this.host, report)
    this.annotations = new AnnotationStores(this.host, report)
    this.remoteImages = new RemoteImages(deviceLocal, this.host.network, report)
    this.readerPanel = new ReaderPanelPrefs(deviceLocal, report)
    this.minimap = new MinimapPrefs(deviceLocal, report)
    this.cameras = new BoardCameras(deviceLocal, report)
    this.annotationPrefs = new AnnotationPrefs(synchronized, report)
    const store = (folder: string, label: string) => new PictureStore(deviceLocal, folder, label, report)
    this.pictures = {
      pdf: store('pdf-thumbnails', 'pdf thumbnail'),
      image: store('image-thumbnails', 'image thumbnail'),
      page: store('page-thumbnails', 'page thumbnail'),
      typeset: store('card-typesets', 'card typeset'),
    }
  }

  readonly report = (stage: string, error: unknown): void => this.ctx.logger('whiteboard').error('%s failed: %s', stage, error)

  /** A canvas showing a board in `view`. */
  canvas(view: BoardViewContext): WhiteboardCanvas {
    if (!this.loaded) {
      this.loaded = true
      for (const kept of [this.readerPanel, this.annotationPrefs, this.minimap, this.cameras, this.remoteImages]) kept.load()
    }
    return new WhiteboardCanvas(
      view,
      this.host,
      this.readerPanel,
      this.annotations,
      this.annotationPrefs,
      this.pictures,
      this.minimap,
      this.cameras,
      this.documents,
      this.remoteImages,
    )
  }

  /** What agents changed on a board shown on `canvas`. */
  pending(canvas: WhiteboardCanvas, file: BoardFile): PendingBoard {
    return new PendingBoard(this.ctx.pendingEdits, canvas, file)
  }

  *[Service.init]() {
    this.ctx.on('client/saving', () => this.files.flush())
    // the models are another plugin's, which may be switched on and off while boards are open
    this.ctx.inject(['models'], (ctx) => {
      const follow = () => this.open.all().forEach((canvas) => canvas.followWriter())
      ctx.effect(() => {
        follow()
        return () => {
          for (const canvas of this.open.all()) canvas.finishGenerations()
          // once they are gone
          setTimeout(follow)
        }
      }, 'the models come and go')
    })
    yield () => this.dispose()
  }

  private dispose(): void {
    this.files.dispose()
    this.documents.dispose()
    this.annotations.dispose()
    this.remoteImages.dispose()
    for (const store of Object.values(this.pictures)) store.dispose()
  }
}

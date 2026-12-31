import fuzzysort from 'fuzzysort'
import { type App, type TFile, type TFolder } from '../platform/app.ts'

import { type MentionableFile, type MentionableFolder } from '../types/mentionable.ts'

import { IMAGE_FILE_EXTENSIONS } from './llm/image.ts'

const TEXT_MENTION_SEARCHABLE_EXTENSIONS = ['base', 'canvas', 'json', 'txt', 'yaml', 'yml']

/** Extensions included in @ mention fuzzy search (vault files). */
export const MENTION_SEARCHABLE_EXTENSIONS = new Set(['md', 'pdf', ...TEXT_MENTION_SEARCHABLE_EXTENSIONS, ...IMAGE_FILE_EXTENSIONS])

/** Steps from one to the other through the folders; `null` when they share no top folder. */
function calculateFileDistance(file1: { path: string }, file2: { path: string }): number | null {
  const path1 = file1.path.split('/')
  const path2 = file2.path.split('/')
  if (path1[0] !== path2[0]) return null
  let common = 0
  while (common < path1.length && common < path2.length && path1[common] === path2[common]) common++
  return path1.length - common + (path2.length - common)
}

export type SearchableMentionable = MentionableFile | MentionableFolder

type FileWithMetadata = {
  type: 'file'
  path: string
  name: string
  file: TFile
  opened: boolean
  distance: number | null
  daysSinceLastModified: number
}

type FolderWithMetadata = {
  type: 'folder'
  path: string
  name: string
  folder: TFolder
  distance: number | null
}

type SearchItem = FolderWithMetadata | FileWithMetadata

function scoreFnWithBoost({ searchItem, pathScore, nameScore }: { searchItem: SearchItem; pathScore: number; nameScore: number }): number {
  const score = Math.max(pathScore, nameScore)

  let boost = 1
  switch (searchItem.type) {
    case 'file': {
      const { opened, distance, daysSinceLastModified } = searchItem

      // Boost for open files
      if (opened) boost = Math.max(boost, 3)

      // Boost for recently modified files
      if (daysSinceLastModified < 30) {
        const recentBoost = 1 + 2 / (daysSinceLastModified + 2)
        boost = Math.max(boost, recentBoost)
      }

      // Boost for nearby files
      if (distance !== null && distance > 0 && distance <= 5) {
        const nearbyBoost = 1 + 0.5 / Math.max(distance - 1, 1)
        boost = Math.max(boost, nearbyBoost)
      }

      break
    }
    case 'folder': {
      const { distance } = searchItem

      // Boost for nearby folders
      if (distance !== null && distance > 0 && distance <= 5) {
        const nearbyBoost = 1 + 0.5 / Math.max(distance - 1, 1)
        boost = Math.max(boost, nearbyBoost)
      }

      break
    }
  }

  // Normalize the boost
  const normalizedScore = boost > 1 ? Math.log(boost * score + 1) / Math.log(boost + 1) : score
  return normalizedScore
}

function getEmptyQueryResult(searchItems: SearchItem[], limit: number, currentFile?: TFile | null): SearchableMentionable[] {
  // Sort files based on a custom scoring function
  const sortedFiles = searchItems.sort((a, b) => {
    const scoreA = scoreFnWithBoost({
      searchItem: a,
      pathScore: 0.5, // Use 0.5 as a base score
      nameScore: 0.5,
    })
    const scoreB = scoreFnWithBoost({
      searchItem: b,
      pathScore: 0.5,
      nameScore: 0.5,
    })
    return scoreB - scoreA // Sort in descending order
  })

  if (currentFile) {
    const currentIndex = sortedFiles.findIndex((item) => item.type === 'file' && item.file.path === currentFile.path)
    if (currentIndex > 0) {
      const [currentItem] = sortedFiles.splice(currentIndex, 1)
      sortedFiles.unshift(currentItem)
    }
  }

  // Return only the top 'limit' files
  return sortedFiles.slice(0, limit).map((item) => searchItemToMentionable(item))
}

export function fuzzySearchFolders(app: App, query: string): MentionableFolder[] {
  const allFolders = app.vault.getFolders().filter((folder) => folder.path.length > 0)

  if (!query.trim()) {
    return allFolders
      .slice()
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((folder) => ({
        type: 'folder',
        folder,
      }))
  }

  const folderItems = allFolders.map((folder) => ({
    path: folder.path,
    name: folder.name,
    folder,
  }))

  return fuzzysort
    .go(query, folderItems, {
      keys: ['path', 'name'],
      threshold: 0.2,
      all: true,
    })
    .map((result) => ({
      type: 'folder',
      folder: result.obj.folder,
    }))
}

export function fuzzySearch(
  app: App,
  query: string,
  /** Extensions of the other files Topos can open, such as boards. */
  extraSearchableExtensions?: Iterable<string>,
): SearchableMentionable[] {
  const currentFile = app.workspace.getActiveFile()
  const openFiles = app.workspace.getOpenFiles()

  const searchableExtensions = extraSearchableExtensions
    ? new Set([...MENTION_SEARCHABLE_EXTENSIONS, ...extraSearchableExtensions])
    : MENTION_SEARCHABLE_EXTENSIONS

  const allSupportedFiles = app.vault.getFiles().filter((file) => searchableExtensions.has(file.extension.toLowerCase()))

  const allFilesWithMetadata: SearchItem[] = allSupportedFiles.map((file) => ({
    type: 'file',
    path: file.path,
    name: file.name,
    file,
    opened: openFiles.some((f) => f.path === file.path),
    distance: currentFile ? (currentFile.path === file.path ? null : calculateFileDistance(currentFile, file)) : null,
    daysSinceLastModified: (Date.now() - (file.mtime ?? 0)) / (1000 * 60 * 60 * 24),
  }))

  const allFolders = app.vault.getFolders()
  const allFoldersWithMetadata: SearchItem[] = allFolders.map((folder) => ({
    type: 'folder',
    path: folder.path,
    name: folder.name,
    folder,
    distance: currentFile ? calculateFileDistance(currentFile, folder) : null,
  }))

  const searchItems: SearchItem[] = [...allFilesWithMetadata, ...allFoldersWithMetadata]

  if (!query) {
    return getEmptyQueryResult(searchItems, 20, currentFile)
  }

  const results = fuzzysort.go(query, searchItems, {
    keys: ['path', 'name'],
    threshold: 0.2,
    limit: 20,
    all: true,
    scoreFn: (result) =>
      scoreFnWithBoost({
        searchItem: result.obj,
        pathScore: result[0].score,
        nameScore: result[1].score,
      }),
  })

  return results.map((result) => searchItemToMentionable(result.obj))
}

function searchItemToMentionable(item: SearchItem): SearchableMentionable {
  switch (item.type) {
    case 'file':
      return {
        type: 'file',
        file: item.file,
      }
    case 'folder':
      return {
        type: 'folder',
        folder: item.folder,
      }
  }
}

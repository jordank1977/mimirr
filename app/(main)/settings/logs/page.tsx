'use client'
import { logToClient } from "@/lib/utils/client-logger"

import { useState, useEffect, useRef, useCallback } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'

interface LogFile {
  name: string
  size: number
  lastModified: string
}

export default function LogsSettingsPage() {
  const [logLevel, setLogLevel] = useState('info')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null)
  const [logFiles, setLogFiles] = useState<LogFile[]>([])
  const [loadingLogs, setLoadingLogs] = useState(true)
  const [selectedLog, setSelectedLog] = useState<string | null>(null)
  const [logContent, setLogContent] = useState<string>('')
  const [loadingContent, setLoadingContent] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [levelFilter, setLevelFilter] = useState<string>('')
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [debouncedSearch, setDebouncedSearch] = useState<string>('')
  const [tailLines, setTailLines] = useState<number>(500)
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true)
  const logContainerRef = useRef<HTMLPreElement>(null)

  // 250ms debounce for search query
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery)
    }, 250)
    return () => clearTimeout(timer)
  }, [searchQuery])

  const fetchLogContent = useCallback(async (isAutoRefresh = false) => {
    if (!selectedLog) {
      setLogContent('')
      return
    }

    if (!isAutoRefresh) setLoadingContent(true)
    else setIsRefreshing(true)

    try {
      const params = new URLSearchParams({
        file: selectedLog,
        tail: String(tailLines),
      })
      if (levelFilter) {
        params.set('level', levelFilter)
      }
      if (debouncedSearch.trim()) {
        params.set('search', debouncedSearch.trim())
      }

      const response = await fetch(`/api/logs/view?${params.toString()}`)
      if (response.ok) {
        const text = await response.text()

        // Check scroll position before updating content
        const container = logContainerRef.current
        let isAtBottom = true
        if (container) {
          const threshold = 10 // pixels
          isAtBottom = Math.abs(container.scrollHeight - container.scrollTop - container.clientHeight) <= threshold
        }

        setLogContent(text)

        // Only auto-scroll if user was already at the bottom
        if (isAtBottom && container) {
          setTimeout(() => {
            if (logContainerRef.current) {
              logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight
            }
          }, 0)
        }
      } else {
        if (!isAutoRefresh) setLogContent(`Error loading log file: ${response.status} ${response.statusText}`)
      }
    } catch (error) {
      logToClient('error', 'Failed to fetch log content:', { error: error instanceof Error ? error.message : error })
      if (!isAutoRefresh) setLogContent('Error loading log content')
    } finally {
      if (!isAutoRefresh) setLoadingContent(false)
      else setIsRefreshing(false)
    }
  }, [selectedLog, tailLines, levelFilter, debouncedSearch])

  const refreshLogFilesList = useCallback(async () => {
    try {
      const response = await fetch('/api/logs')
      if (response.ok) {
        const data: LogFile[] = await response.json()
        setLogFiles(data)
      }
    } catch {
      // Fail silently on background metadata refresh
    }
  }, [])

  // Deduplicated initial mount fetch
  useEffect(() => {
    async function initSettingsAndLogs() {
      try {
        const [settingsRes, logsRes] = await Promise.all([
          fetch('/api/settings/logs'),
          fetch('/api/logs'),
        ])

        let currentLevel = 'info'
        if (settingsRes.ok) {
          const settingsData = await settingsRes.json()
          currentLevel = settingsData.level || 'info'
          setLogLevel(currentLevel)
        }

        if (logsRes.ok) {
          const filesData: LogFile[] = await logsRes.json()
          setLogFiles(filesData)

          // Auto-select appropriate stream on initial load if no log is selected
          if (filesData.length > 0 && !selectedLog) {
            if (currentLevel === 'debug') {
              const debugFiles = filesData.filter((f) => f.name.includes('debug'))
              if (debugFiles.length > 0) {
                setSelectedLog(debugFiles[0].name)
                return
              }
            }
            const stdFiles = filesData.filter((f) => !f.name.includes('debug'))
            if (stdFiles.length > 0) {
              setSelectedLog(stdFiles[0].name)
            } else {
              setSelectedLog(filesData[0].name)
            }
          }
        }
      } catch (error) {
        logToClient('error', 'Failed to initialize log settings and files:', {
          error: error instanceof Error ? error.message : error,
        })
      } finally {
        setLoading(false)
        setLoadingLogs(false)
      }
    }

    initSettingsAndLogs()
  }, [])

  // Refetch content when selectedLog or viewer controls change
  useEffect(() => {
    fetchLogContent()
  }, [fetchLogContent])

  // Setup auto-polling with silent metadata refresh
  useEffect(() => {
    if (!autoRefresh || !selectedLog) return

    const intervalId = setInterval(() => {
      // Only auto-refresh if the page is visible
      if (document.visibilityState === 'visible') {
        fetchLogContent(true)
        refreshLogFilesList()
      }
    }, 5000)

    return () => clearInterval(intervalId)
  }, [autoRefresh, selectedLog, fetchLogContent, refreshLogFilesList])

  const handleSave = async () => {
    setSaving(true)
    setMessage(null)
    try {
      const response = await fetch('/api/settings/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level: logLevel }),
      })

      if (response.ok) {
        setMessage({ type: 'success', text: 'Log level saved.' })

        // Auto-switch to the appropriate log stream based on the new level
        if (logFiles.length > 0) {
          if (logLevel === 'debug') {
            const debugFiles = logFiles.filter(f => f.name.includes('debug'))
            if (debugFiles.length > 0) {
              setSelectedLog(debugFiles[0].name)
            }
          } else {
            const stdFiles = logFiles.filter(f => !f.name.includes('debug'))
            if (stdFiles.length > 0) {
              setSelectedLog(stdFiles[0].name)
            }
          }
        }
      } else {
        const data = await response.json()
        setMessage({ type: 'error', text: data.error || 'Failed to save log level' })
      }
    } catch {
      setMessage({
        type: 'error',
        text: 'Could not save the log level. Check the server connection and try again.',
      })
    } finally {
      setSaving(false)
    }
  }

  const handleViewLog = (filename: string) => {
    window.open(`/api/logs/view?file=${encodeURIComponent(filename)}&tail=0`, '_blank')
  }

  const handleSelectLog = (filename: string) => {
    setSelectedLog(filename)
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 Bytes'
    const k = 1024
    const sizes = ['Bytes', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
  }

  const formatDate = (dateString: string): string => {
    const date = new Date(dateString)
    return date.toLocaleDateString() + ' ' + date.toLocaleTimeString()
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <p className="text-sm text-foreground-muted">Loading log settings</p>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <Card>
        <CardHeader>
          <CardTitle>Logging</CardTitle>
          <CardDescription>
            Control how much detail Mimirr writes to its rotating log files
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <div>
              <label
                htmlFor="log-level"
                className="block text-sm font-medium text-foreground mb-2"
              >
                Log level
              </label>
              <select
                id="log-level"
                value={logLevel}
                onChange={(e) => setLogLevel(e.target.value)}
                className="flex h-10 w-full rounded-lg border border-border bg-background-deep px-3 text-sm text-foreground hover:border-border-light focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/60 transition-[border-color,box-shadow] duration-150 ease-unslop"
              >
                <option value="info">Info (Default)</option>
                <option value="warn">Warning</option>
                <option value="error">Error</option>
                <option value="debug">Debug (Verbose)</option>
              </select>
            </div>
            <div>
              <Button onClick={handleSave} disabled={saving}>
                {saving ? 'Saving' : 'Save log level'}
              </Button>
            </div>
          </div>

          {message && (
            <p
              role="status"
              className={`text-sm ${
                message.type === 'success' ? 'text-accent-green' : 'text-accent-red'
              }`}
            >
              {message.text}
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Log files</CardTitle>
          <CardDescription>
            Select a file to inspect its recent lines below, or open the full file in a new tab
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {loadingLogs ? (
            <p className="py-4 text-center text-sm text-foreground-muted">Loading log files</p>
          ) : logFiles.length === 0 ? (
            <p className="py-4 text-center text-sm text-foreground-muted">No log files found</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-border bg-background-deep/60">
                    <th className="text-left py-2.5 px-4 font-mono text-xs font-normal text-foreground-muted">
                      File
                    </th>
                    <th className="text-left py-2.5 px-4 font-mono text-xs font-normal text-foreground-muted">
                      Size
                    </th>
                    <th className="text-left py-2.5 px-4 font-mono text-xs font-normal text-foreground-muted">
                      Updated
                    </th>
                    <th className="text-right py-2.5 px-4 font-mono text-xs font-normal text-foreground-muted">
                      Raw
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {logFiles.map((file) => {
                    const isSelected = selectedLog === file.name
                    return (
                      <tr
                        key={file.name}
                        className={`border-b border-border last:border-b-0 transition-colors duration-150 ease-unslop ${
                          isSelected ? 'bg-background-hover' : 'hover:bg-background-hover/50'
                        }`}
                      >
                        <td className="p-0">
                          <button
                            type="button"
                            onClick={() => handleSelectLog(file.name)}
                            aria-pressed={isSelected}
                            className="flex w-full items-center gap-2.5 py-3 px-4 text-left font-mono text-xs sm:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/70"
                          >
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                isSelected ? 'bg-primary' : 'bg-border-light'
                              }`}
                            />
                            <span>{file.name}</span>
                            {isSelected && (
                              <span className="font-mono text-xs text-primary">Viewing</span>
                            )}
                          </button>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-foreground-secondary whitespace-nowrap">
                          {formatFileSize(file.size)}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums text-foreground-muted whitespace-nowrap">
                          {formatDate(file.lastModified)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleViewLog(file.name)}
                          >
                            Open raw
                          </Button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {selectedLog && (
            <div className="space-y-4 border-t border-border pt-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <h4 className="font-mono text-sm font-medium text-foreground truncate">
                    {selectedLog}
                  </h4>
                  {isRefreshing && (
                    <span className="font-mono text-xs text-foreground-muted shrink-0">
                      Refreshing
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setAutoRefresh((prev) => !prev)}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        autoRefresh ? 'bg-accent-green' : 'bg-foreground-muted/50'
                      }`}
                    />
                    {autoRefresh ? 'Auto-refresh: 5s' : 'Auto-refresh: paused'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fetchLogContent(false)}
                    disabled={loadingContent || isRefreshing}
                  >
                    Refresh
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleViewLog(selectedLog)}
                  >
                    Open in new tab
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-3 bg-background-deep border border-border rounded-lg items-end">
                <div className="sm:col-span-6">
                  <label
                    htmlFor="log-search"
                    className="block font-mono text-xs text-foreground-muted mb-1.5"
                  >
                    Filter
                  </label>
                  <input
                    id="log-search"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Text or request ID"
                    className="w-full h-9 px-3 py-1.5 bg-background-card border border-border rounded-lg text-sm text-foreground placeholder:text-foreground-muted hover:border-border-light focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/60 transition-[border-color,box-shadow] duration-150 ease-unslop"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label
                    htmlFor="log-level-filter"
                    className="block font-mono text-xs text-foreground-muted mb-1.5"
                  >
                    Level
                  </label>
                  <select
                    id="log-level-filter"
                    value={levelFilter}
                    onChange={(e) => setLevelFilter(e.target.value)}
                    className="w-full h-9 px-3 py-1.5 bg-background-card border border-border rounded-lg text-sm text-foreground hover:border-border-light focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/60 transition-[border-color,box-shadow] duration-150 ease-unslop"
                  >
                    <option value="">All levels</option>
                    <option value="debug">Debug and above</option>
                    <option value="info">Info and above</option>
                    <option value="warn">Warnings and errors</option>
                    <option value="error">Errors only</option>
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label
                    htmlFor="log-tail-lines"
                    className="block font-mono text-xs text-foreground-muted mb-1.5"
                  >
                    Lines
                  </label>
                  <select
                    id="log-tail-lines"
                    value={tailLines}
                    onChange={(e) => setTailLines(Number(e.target.value))}
                    className="w-full h-9 px-3 py-1.5 bg-background-card border border-border rounded-lg text-sm text-foreground hover:border-border-light focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/60 transition-[border-color,box-shadow] duration-150 ease-unslop"
                  >
                    <option value={200}>Last 200 lines</option>
                    <option value={500}>Last 500 lines</option>
                    <option value={1000}>Last 1,000 lines</option>
                    <option value={0}>All lines</option>
                  </select>
                </div>
              </div>

              <div className="border border-border rounded-lg bg-background-deep">
                {loadingContent ? (
                  <p className="p-4 text-center text-sm text-foreground-muted">
                    Loading log output
                  </p>
                ) : (
                  <pre
                    ref={logContainerRef}
                    className="p-4 overflow-auto max-h-[500px] text-xs leading-relaxed text-foreground-secondary whitespace-pre-wrap font-mono tabular-nums"
                  >
                    {logContent || 'No matching log lines'}
                  </pre>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

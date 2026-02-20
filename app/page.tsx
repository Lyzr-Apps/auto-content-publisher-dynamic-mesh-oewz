'use client'

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { callAIAgent } from '@/lib/aiAgent'
import { listSchedules, getScheduleLogs, pauseSchedule, resumeSchedule, triggerScheduleNow, cronToHuman } from '@/lib/scheduler'
import type { Schedule, ExecutionLog } from '@/lib/scheduler'
import { FaInstagram, FaTiktok, FaYoutube, FaLinkedin } from 'react-icons/fa'
import { SiSubstack } from 'react-icons/si'
import { FiClock, FiCheck, FiX, FiSend, FiRefreshCw, FiPlay, FiPause, FiChevronDown, FiChevronUp, FiAlertCircle, FiHash, FiFileText, FiCalendar, FiCopy, FiTrash2, FiSkipForward, FiSettings } from 'react-icons/fi'
import { HiOutlineNewspaper, HiOutlineSparkles } from 'react-icons/hi2'

// ─── Constants ──────────────────────────────────────────────────────────────
const MANAGER_AGENT_ID = '699825855dc0cb2d89ef874e'
const DISTRIBUTION_AGENT_ID = '699825859267270c12d34dda'
const SCHEDULE_ID = '69982590399dfadeac37c7c2'
const HISTORY_KEY = 'contentflow_history'
const PREFS_KEY = 'contentflow_prefs'

// ─── Types ──────────────────────────────────────────────────────────────────
interface TranscriptionData {
  cleaned_transcript?: string
  key_themes?: string[]
  main_takeaways?: string[]
  summary?: string
}

interface PlatformCaptionData {
  caption?: string
  hashtags?: string[]
}

interface LinkedInData {
  post_content?: string
  cta?: string
  character_count?: number
}

interface SubstackData {
  headline?: string
  article_content?: string
  word_count?: number
  subscriber_cta?: string
}

interface PipelineResult {
  pipeline_status?: string
  video_name?: string
  transcription?: TranscriptionData
  tiktok?: PlatformCaptionData
  instagram?: PlatformCaptionData
  youtube?: PlatformCaptionData
  linkedin?: LinkedInData
  substack?: SubstackData
}

interface DistributionPlatform {
  platform?: string
  status?: string
  message?: string
}

interface DistributionResult {
  distribution_status?: string
  platforms?: DistributionPlatform[]
}

interface HistoryEntry {
  id: string
  date: string
  videoName: string
  transcriptPreview: string
  platforms: string[]
  status: string
  content: PipelineResult
  editedContent: Record<string, string>
}

interface Notification {
  message: string
  type: 'success' | 'error' | 'info'
}

type PlatformStatus = 'pending' | 'approved' | 'sent' | 'failed'
type ActiveSection = 'dashboard' | 'history' | 'settings'

// ─── JSON Parser ────────────────────────────────────────────────────────────
function parseAgentResult(result: any): any {
  if (!result) return null
  if (typeof result === 'object' && !Array.isArray(result)) {
    if (result.pipeline_status || result.tiktok || result.linkedin || result.substack) {
      return result
    }
    if (result.distribution_status || result.platforms) {
      return result
    }
    if (result.result) {
      return parseAgentResult(result.result)
    }
    const textField = result.text || result.message || result.response || result.content
    if (typeof textField === 'string') {
      try {
        return parseAgentResult(JSON.parse(textField))
      } catch {
        return result
      }
    }
    return result
  }
  if (typeof result === 'string') {
    try {
      return parseAgentResult(JSON.parse(result))
    } catch {
      return null
    }
  }
  return result
}

// ─── Markdown Renderer ──────────────────────────────────────────────────────
function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold">
        {part}
      </strong>
    ) : (
      part
    )
  )
}

function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-2">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### '))
          return (
            <h4 key={i} className="font-semibold text-sm mt-3 mb-1">
              {line.slice(4)}
            </h4>
          )
        if (line.startsWith('## '))
          return (
            <h3 key={i} className="font-semibold text-base mt-3 mb-1">
              {line.slice(3)}
            </h3>
          )
        if (line.startsWith('# '))
          return (
            <h2 key={i} className="font-bold text-lg mt-4 mb-2">
              {line.slice(2)}
            </h2>
          )
        if (line.startsWith('- ') || line.startsWith('* '))
          return (
            <li key={i} className="ml-4 list-disc text-sm">
              {formatInline(line.slice(2))}
            </li>
          )
        if (/^\d+\.\s/.test(line))
          return (
            <li key={i} className="ml-4 list-decimal text-sm">
              {formatInline(line.replace(/^\d+\.\s/, ''))}
            </li>
          )
        if (!line.trim()) return <div key={i} className="h-1" />
        return (
          <p key={i} className="text-sm">
            {formatInline(line)}
          </p>
        )
      })}
    </div>
  )
}

// ─── Clipboard ──────────────────────────────────────────────────────────────
function copyToClipboard(text: string): Promise<void> {
  return navigator.clipboard.writeText(text).catch(() => {
    const textarea = document.createElement('textarea')
    textarea.value = text
    document.body.appendChild(textarea)
    textarea.select()
    document.execCommand('copy')
    document.body.removeChild(textarea)
  })
}

// ─── Sample Data ────────────────────────────────────────────────────────────
const SAMPLE_TRANSCRIPT = `Today we're diving deep into the future of AI-powered content creation. The landscape is shifting dramatically as creators leverage automation tools to repurpose their video content across multiple platforms simultaneously. Three key insights emerged from our research: first, consistency beats virality every single time. Second, platform-native formatting matters more than ever. And third, the creators who embrace AI-assisted workflows are seeing 3x more engagement. Let me break down exactly how this works and why you should care.`

const SAMPLE_PIPELINE_RESULT: PipelineResult = {
  pipeline_status: 'completed',
  video_name: 'AI Content Creation Future - Episode 47',
  transcription: {
    cleaned_transcript: SAMPLE_TRANSCRIPT,
    key_themes: ['AI content creation', 'Multi-platform distribution', 'Creator economy', 'Automation workflows'],
    main_takeaways: [
      'Consistency beats virality for long-term growth',
      'Platform-native formatting increases engagement by 2x',
      'AI-assisted workflows yield 3x more engagement'
    ],
    summary: 'An exploration of how AI-powered tools are transforming content creation, with three key insights about consistency, platform-native formatting, and the measurable impact of automation on creator engagement metrics.'
  },
  tiktok: {
    caption: 'AI is changing the creator game forever. Here are 3 things nobody tells you about content automation. Number 3 will blow your mind.',
    hashtags: ['#AIContent', '#CreatorEconomy', '#ContentCreation', '#TikTokGrowth', '#Automation']
  },
  instagram: {
    caption: 'The future of content creation is here, and it is powered by AI.\n\nWe spent months researching how top creators leverage automation, and the results are staggering:\n\n1. Consistency > Virality (always)\n2. Platform-native formatting = 2x engagement\n3. AI workflows = 3x output\n\nThe creators who adapt will thrive. The ones who do not will struggle to keep up.\n\nSave this post for later. You will need it.',
    hashtags: ['#ContentCreation', '#AITools', '#CreatorLife', '#DigitalMarketing', '#ContentStrategy']
  },
  youtube: {
    caption: 'The Future of AI Content Creation: 3 Insights That Changed Everything | In this episode, we break down the latest research on AI-powered content workflows and reveal why the smartest creators are already making the switch. Learn how consistency, platform-native formatting, and automation are reshaping the creator economy.',
    hashtags: ['#AIContentCreation', '#CreatorEconomy', '#ContentAutomation', '#YouTubeGrowth', '#DigitalContent']
  },
  linkedin: {
    post_content: 'I have been studying how top content creators use AI to scale their output.\n\nThe results surprised me.\n\nAfter analyzing hundreds of creator workflows, three patterns emerged:\n\n1. Consistency compounds. The creators posting daily outperform those chasing viral moments by 10x over 12 months.\n\n2. Format matters. Content reformatted for each platform sees 2x higher engagement than cross-posted identical content.\n\n3. AI amplifies humans. Creators using AI-assisted workflows produce 3x more content without sacrificing quality.\n\nThe takeaway? AI is not replacing creators. It is giving disciplined creators an unfair advantage.\n\nWhat is your experience with AI in content creation?',
    cta: 'Follow for more insights on the future of content creation and AI.',
    character_count: 672
  },
  substack: {
    headline: 'The AI Content Revolution: Why Smart Creators Are 3x More Productive',
    article_content: 'The content creation landscape is undergoing its most significant transformation since the rise of social media.\n\nAfter months of research and conversations with top creators across platforms, three undeniable truths have emerged about the role of AI in modern content creation.\n\n## Consistency Is the New Virality\n\nThe data is clear: creators who maintain a consistent publishing schedule outperform those chasing viral moments. Over a 12-month period, consistent creators see 10x the growth of their sporadic counterparts.\n\nThis is where AI becomes invaluable. By automating the repurposing process, creators can maintain presence across five or more platforms without burning out.\n\n## Platform-Native Formatting Is Non-Negotiable\n\nGone are the days of posting the same content everywhere. Our research shows that content specifically formatted for each platform generates 2x the engagement of cross-posted content.\n\nEach platform has its own language, its own rhythm. TikTok wants punchy and provocative. LinkedIn wants thoughtful and professional. Substack wants deep and nuanced.\n\n## The 3x Productivity Multiplier\n\nCreators leveraging AI-assisted workflows are producing three times more content than their peers, and here is the key part: without any measurable drop in quality.\n\nThe secret is not having AI write your content. It is having AI help you repurpose your best ideas across formats and platforms.\n\n---\n\nThe creators who embrace this shift will define the next era of digital media. The question is not whether AI will transform content creation. It is whether you will be among the early adopters or the late majority.',
    word_count: 1247,
    subscriber_cta: 'Subscribe to get weekly insights on AI-powered content strategies delivered to your inbox.'
  }
}

// ─── Platform Config ────────────────────────────────────────────────────────
const PLATFORMS = [
  { key: 'tiktok', name: 'TikTok', icon: FaTiktok, tone: 'Casual & Fun', hasHashtags: true },
  { key: 'instagram', name: 'Instagram', icon: FaInstagram, tone: 'Visual Story', hasHashtags: true },
  { key: 'youtube', name: 'YouTube', icon: FaYoutube, tone: 'SEO Optimized', hasHashtags: true },
  { key: 'linkedin', name: 'LinkedIn', icon: FaLinkedin, tone: 'Professional', hasHashtags: false },
  { key: 'substack', name: 'Substack', icon: SiSubstack, tone: 'Long-Form Narrative', hasHashtags: false },
] as const

type PlatformKey = typeof PLATFORMS[number]['key']

// ─── ErrorBoundary ──────────────────────────────────────────────────────────
class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, error: '' }
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
          <div className="text-center p-8 max-w-md">
            <h2 className="text-xl font-semibold mb-2">Something went wrong</h2>
            <p className="text-muted-foreground mb-4 text-sm">{this.state.error}</p>
            <button
              onClick={() => this.setState({ hasError: false, error: '' })}
              className="px-4 py-2 bg-primary text-primary-foreground text-sm"
            >
              Try again
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// ─── Sub-Components ─────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  const s = (status ?? '').toLowerCase()
  let classes = 'px-2 py-0.5 text-xs font-medium border inline-block'
  if (s === 'pending') classes += ' bg-yellow-50 border-yellow-200 text-yellow-800'
  else if (s === 'approved') classes += ' bg-green-50 border-green-200 text-green-800'
  else if (s === 'sent') classes += ' bg-blue-50 border-blue-200 text-blue-800'
  else if (s === 'failed') classes += ' bg-red-50 border-red-200 text-red-800'
  else if (s === 'completed') classes += ' bg-green-50 border-green-200 text-green-800'
  else if (s === 'skipped') classes += ' bg-gray-50 border-gray-200 text-gray-600'
  else classes += ' bg-secondary border-border text-secondary-foreground'
  return <span className={classes}>{status ?? 'Unknown'}</span>
}

function HashtagPill({ tag }: { tag: string }) {
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-secondary text-secondary-foreground text-xs border border-border mr-1 mb-1">
      <FiHash className="w-3 h-3" />
      {tag?.startsWith('#') ? tag.slice(1) : tag}
    </span>
  )
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  const handleCopy = useCallback(() => {
    copyToClipboard(text ?? '')
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }, [text])
  return (
    <button onClick={handleCopy} className="inline-flex items-center gap-1.5 px-2 py-1 text-xs border border-border bg-background text-foreground hover:bg-secondary transition-colors">
      {copied ? <><FiCheck className="w-3 h-3" /> Copied</> : <><FiCopy className="w-3 h-3" /> {label ?? 'Copy'}</>}
    </button>
  )
}

function SkipToggle({ skipped, onToggle }: { skipped: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle} className={`inline-flex items-center gap-1.5 px-2 py-1 text-xs border transition-colors ${skipped ? 'bg-muted border-border text-muted-foreground' : 'bg-background border-border text-foreground hover:bg-secondary'}`}>
      <FiSkipForward className="w-3 h-3" />
      {skipped ? 'Skipped' : 'Skip'}
    </button>
  )
}

// ─── Platform Card ──────────────────────────────────────────────────────────
function PlatformCard({
  platform,
  content,
  editedContent,
  onEditContent,
  status,
  skipped,
  onToggleSkip,
}: {
  platform: typeof PLATFORMS[number]
  content: PipelineResult
  editedContent: Record<string, string>
  onEditContent: (key: string, value: string) => void
  status: PlatformStatus
  skipped: boolean
  onToggleSkip: () => void
}) {
  const [expanded, setExpanded] = useState(true)
  const Icon = platform.icon

  const getContentText = (): string => {
    if (editedContent[platform.key] !== undefined) return editedContent[platform.key]
    const pd = content?.[platform.key as keyof PipelineResult]
    if (!pd || typeof pd !== 'object') return ''
    if (platform.key === 'linkedin') return (pd as LinkedInData)?.post_content ?? ''
    if (platform.key === 'substack') return (pd as SubstackData)?.article_content ?? ''
    return (pd as PlatformCaptionData)?.caption ?? ''
  }

  const getHashtags = (): string[] => {
    const pd = content?.[platform.key as keyof PipelineResult]
    if (!pd || typeof pd !== 'object') return []
    if ('hashtags' in pd && Array.isArray((pd as PlatformCaptionData).hashtags)) {
      return (pd as PlatformCaptionData).hashtags as string[]
    }
    return []
  }

  const getExtraInfo = (): React.ReactNode => {
    const pd = content?.[platform.key as keyof PipelineResult]
    if (!pd || typeof pd !== 'object') return null
    if (platform.key === 'linkedin') {
      const ld = pd as LinkedInData
      return (
        <div className="space-y-2 mt-3">
          {ld?.cta && (
            <div className="text-xs">
              <span className="font-medium text-muted-foreground">CTA: </span>
              <span className="text-foreground">{ld.cta}</span>
            </div>
          )}
          {(ld?.character_count ?? 0) > 0 && (
            <div className="text-xs text-muted-foreground">{ld.character_count} characters</div>
          )}
        </div>
      )
    }
    if (platform.key === 'substack') {
      const sd = pd as SubstackData
      return (
        <div className="space-y-2 mt-3">
          {sd?.headline && (
            <div className="text-xs">
              <span className="font-medium text-muted-foreground">Headline: </span>
              <span className="font-serif font-bold text-foreground">{sd.headline}</span>
            </div>
          )}
          {(sd?.word_count ?? 0) > 0 && (
            <div className="text-xs text-muted-foreground">{sd.word_count} words</div>
          )}
          {sd?.subscriber_cta && (
            <div className="text-xs">
              <span className="font-medium text-muted-foreground">CTA: </span>
              <span className="text-foreground">{sd.subscriber_cta}</span>
            </div>
          )}
        </div>
      )
    }
    return null
  }

  const contentText = getContentText()
  const hashtags = getHashtags()
  const charCount = contentText.length

  return (
    <div className={`border border-border bg-card ${skipped ? 'opacity-50' : ''}`}>
      <div className="flex items-center justify-between px-5 py-3 border-b border-border cursor-pointer" onClick={() => setExpanded(!expanded)}>
        <div className="flex items-center gap-3">
          <Icon className="w-5 h-5 text-foreground" />
          <span className="font-serif font-bold text-sm tracking-tight">{platform.name}</span>
          <span className="text-xs px-2 py-0.5 bg-secondary text-muted-foreground border border-border">{platform.tone}</span>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={status} />
          {expanded ? <FiChevronUp className="w-4 h-4 text-muted-foreground" /> : <FiChevronDown className="w-4 h-4 text-muted-foreground" />}
        </div>
      </div>
      {expanded && (
        <div className="p-5 space-y-3">
          <textarea
            value={contentText}
            onChange={(e) => onEditContent(platform.key, e.target.value)}
            rows={platform.key === 'substack' ? 12 : platform.key === 'linkedin' ? 8 : 4}
            className="w-full p-3 border border-border bg-background text-foreground text-sm font-sans resize-y focus:outline-none focus:ring-1 focus:ring-ring"
            placeholder={`Enter ${platform.name} content...`}
          />
          {platform.hasHashtags && hashtags.length > 0 && (
            <div className="flex flex-wrap gap-0">
              {hashtags.map((tag, i) => (
                <HashtagPill key={i} tag={tag} />
              ))}
            </div>
          )}
          {getExtraInfo()}
          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-muted-foreground">{charCount} characters</span>
            <div className="flex items-center gap-2">
              <SkipToggle skipped={skipped} onToggle={onToggleSkip} />
              <CopyButton text={contentText + (hashtags.length > 0 ? '\n\n' + hashtags.join(' ') : '')} />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── Sidebar ────────────────────────────────────────────────────────────────
function Sidebar({
  activeSection,
  onNavigate,
  scheduleActive,
}: {
  activeSection: ActiveSection
  onNavigate: (section: ActiveSection) => void
  scheduleActive: boolean | null
}) {
  const navItems: { key: ActiveSection; label: string; icon: React.ReactNode }[] = [
    { key: 'dashboard', label: 'Dashboard', icon: <FiFileText className="w-4 h-4" /> },
    { key: 'history', label: 'Content History', icon: <FiCalendar className="w-4 h-4" /> },
    { key: 'settings', label: 'Settings', icon: <FiSettings className="w-4 h-4" /> },
  ]

  return (
    <div className="w-60 min-h-screen border-r border-border bg-card flex flex-col">
      <div className="px-6 py-6 border-b border-border">
        <h1 className="font-serif font-bold text-xl tracking-tight text-foreground">ContentFlow</h1>
        <p className="text-xs text-muted-foreground mt-1 font-sans">AI Content Pipeline</p>
      </div>
      <nav className="flex-1 px-3 py-4 space-y-1">
        {navItems.map((item) => (
          <button
            key={item.key}
            onClick={() => onNavigate(item.key)}
            className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-sans transition-colors text-left ${activeSection === item.key ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-secondary'}`}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </nav>
      <div className="px-4 py-4 border-t border-border">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <div className={`w-2 h-2 ${scheduleActive === null ? 'bg-gray-300' : scheduleActive ? 'bg-green-500' : 'bg-yellow-500'}`} />
          <span className="font-sans">
            Schedule: {scheduleActive === null ? 'Loading...' : scheduleActive ? 'Active' : 'Paused'}
          </span>
        </div>
        <div className="text-xs text-muted-foreground mt-1 font-sans">
          Daily at 9:00 AM ET
        </div>
      </div>
      <div className="px-4 py-3 border-t border-border">
        <div className="text-xs text-muted-foreground font-sans space-y-1">
          <div className="font-medium text-foreground mb-1">Agents</div>
          <div className="flex items-center gap-1.5">
            <HiOutlineSparkles className="w-3 h-3" />
            <span>Content Pipeline Manager</span>
          </div>
          <div className="flex items-center gap-1.5">
            <FiSend className="w-3 h-3" />
            <span>Distribution Agent</span>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Dashboard Section ──────────────────────────────────────────────────────
function DashboardSection({
  transcript,
  setTranscript,
  generatedContent,
  isGenerating,
  isDistributing,
  onGenerate,
  onDistribute,
  platformStatus,
  skippedPlatforms,
  onToggleSkip,
  editedContent,
  onEditContent,
  pipelineStatus,
  lastRunDate,
  activeAgentId,
  notification,
  sampleMode,
  onToggleSample,
}: {
  transcript: string
  setTranscript: (v: string) => void
  generatedContent: PipelineResult | null
  isGenerating: boolean
  isDistributing: boolean
  onGenerate: () => void
  onDistribute: () => void
  platformStatus: Record<string, PlatformStatus>
  skippedPlatforms: Set<string>
  onToggleSkip: (key: string) => void
  editedContent: Record<string, string>
  onEditContent: (key: string, value: string) => void
  pipelineStatus: string
  lastRunDate: string | null
  activeAgentId: string | null
  notification: Notification | null
  sampleMode: boolean
  onToggleSample: () => void
}) {
  const displayContent = sampleMode && !generatedContent ? SAMPLE_PIPELINE_RESULT : generatedContent

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-4xl mx-auto px-8 py-8 space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <h2 className="font-serif font-bold text-2xl tracking-tight">Review Dashboard</h2>
            <p className="text-sm text-muted-foreground mt-1 font-sans">Generate and review content for all platforms</p>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <span className="text-xs text-muted-foreground font-sans">Sample Data</span>
            <div className="relative" onClick={onToggleSample}>
              <div className={`w-9 h-5 border transition-colors ${sampleMode ? 'bg-primary border-primary' : 'bg-secondary border-border'}`} />
              <div className={`absolute top-0.5 w-4 h-4 bg-card border border-border transition-transform ${sampleMode ? 'translate-x-4' : 'translate-x-0.5'}`} />
            </div>
          </label>
        </div>

        {/* Notification */}
        {notification && (
          <div className={`p-3 border text-sm font-sans ${notification.type === 'success' ? 'bg-green-50 border-green-200 text-green-800' : notification.type === 'error' ? 'bg-red-50 border-red-200 text-red-800' : 'bg-blue-50 border-blue-200 text-blue-800'}`}>
            {notification.message}
          </div>
        )}

        {/* Status Bar */}
        <div className="border border-border bg-card p-4">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-4 flex-wrap">
              <div className="flex items-center gap-2">
                <div className={`w-2.5 h-2.5 ${pipelineStatus === 'running' ? 'bg-yellow-500 animate-pulse' : pipelineStatus === 'completed' ? 'bg-green-500' : pipelineStatus === 'error' ? 'bg-red-500' : 'bg-gray-300'}`} />
                <span className="text-sm font-sans font-medium capitalize">{pipelineStatus}</span>
              </div>
              {lastRunDate && (
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <FiClock className="w-3 h-3" />
                  <span className="font-sans">Last run: {lastRunDate}</span>
                </div>
              )}
              {displayContent?.video_name && (
                <span className="text-xs text-muted-foreground font-sans">{displayContent.video_name}</span>
              )}
            </div>
            {activeAgentId && (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <div className="w-1.5 h-1.5 bg-yellow-500 animate-pulse" />
                <span className="font-sans">{activeAgentId === MANAGER_AGENT_ID ? 'Pipeline Manager' : 'Distribution Agent'} active</span>
              </div>
            )}
          </div>
        </div>

        {/* Transcript Input */}
        <div className="border border-border bg-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-serif font-bold text-sm tracking-tight">Video Transcript</h3>
            {displayContent?.transcription?.summary && (
              <span className="text-xs text-muted-foreground font-sans">Summary available below</span>
            )}
          </div>
          <textarea
            value={sampleMode && !transcript ? SAMPLE_TRANSCRIPT : transcript}
            onChange={(e) => setTranscript(e.target.value)}
            rows={6}
            className="w-full p-3 border border-border bg-background text-foreground text-sm font-sans resize-y focus:outline-none focus:ring-1 focus:ring-ring"
            placeholder="Paste your video transcript here..."
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground font-sans">
              {(sampleMode && !transcript ? SAMPLE_TRANSCRIPT : transcript).length} characters
            </span>
            <button
              onClick={onGenerate}
              disabled={isGenerating || (!(sampleMode && !transcript) && !transcript.trim())}
              className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground text-sm font-sans font-medium transition-colors hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isGenerating ? (
                <>
                  <FiRefreshCw className="w-4 h-4 animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <HiOutlineSparkles className="w-4 h-4" />
                  Generate Content
                </>
              )}
            </button>
          </div>
        </div>

        {/* Transcription Analysis */}
        {displayContent?.transcription && (
          <div className="border border-border bg-card p-5 space-y-4">
            <h3 className="font-serif font-bold text-sm tracking-tight">Transcription Analysis</h3>
            {displayContent.transcription.summary && (
              <div>
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider font-sans">Summary</span>
                <p className="text-sm mt-1 font-sans text-foreground">{displayContent.transcription.summary}</p>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {Array.isArray(displayContent.transcription?.key_themes) && displayContent.transcription.key_themes.length > 0 && (
                <div>
                  <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider font-sans">Key Themes</span>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {displayContent.transcription.key_themes.map((theme, i) => (
                      <span key={i} className="px-2 py-0.5 text-xs bg-secondary text-secondary-foreground border border-border">{theme}</span>
                    ))}
                  </div>
                </div>
              )}
              {Array.isArray(displayContent.transcription?.main_takeaways) && displayContent.transcription.main_takeaways.length > 0 && (
                <div>
                  <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider font-sans">Main Takeaways</span>
                  <ul className="mt-2 space-y-1">
                    {displayContent.transcription.main_takeaways.map((takeaway, i) => (
                      <li key={i} className="text-sm font-sans text-foreground flex items-start gap-2">
                        <FiCheck className="w-3 h-3 mt-1 flex-shrink-0 text-green-600" />
                        {takeaway}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Platform Cards */}
        {displayContent && (
          <div className="space-y-4">
            <h3 className="font-serif font-bold text-sm tracking-tight">Platform Content</h3>
            {PLATFORMS.map((platform) => (
              <PlatformCard
                key={platform.key}
                platform={platform}
                content={displayContent}
                editedContent={editedContent}
                onEditContent={onEditContent}
                status={platformStatus[platform.key] ?? 'pending'}
                skipped={skippedPlatforms.has(platform.key)}
                onToggleSkip={() => onToggleSkip(platform.key)}
              />
            ))}
          </div>
        )}

        {/* Empty state */}
        {!displayContent && !isGenerating && (
          <div className="border border-border bg-card p-12 text-center">
            <HiOutlineNewspaper className="w-10 h-10 text-muted-foreground mx-auto mb-4" />
            <h3 className="font-serif font-bold text-lg tracking-tight mb-2">No content generated yet</h3>
            <p className="text-sm text-muted-foreground font-sans max-w-md mx-auto">
              Paste your video transcript above and click Generate, or wait for the next scheduled run at 9:00 AM ET.
            </p>
          </div>
        )}

        {/* Generating spinner */}
        {isGenerating && !displayContent && (
          <div className="border border-border bg-card p-12 text-center">
            <FiRefreshCw className="w-8 h-8 text-muted-foreground mx-auto mb-4 animate-spin" />
            <h3 className="font-serif font-bold text-lg tracking-tight mb-2">Generating Content</h3>
            <p className="text-sm text-muted-foreground font-sans">The pipeline manager is processing your transcript across all platforms...</p>
          </div>
        )}

        {/* Distribution CTA */}
        {displayContent && (
          <div className="border-t border-border bg-card p-5 sticky bottom-0">
            <div className="flex items-center justify-between">
              <div className="text-sm text-muted-foreground font-sans">
                {PLATFORMS.length - skippedPlatforms.size} of {PLATFORMS.length} platforms selected
              </div>
              <button
                onClick={onDistribute}
                disabled={isDistributing || skippedPlatforms.size === PLATFORMS.length}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-sans font-medium transition-colors hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ backgroundColor: 'hsl(0 80% 45%)', color: 'white' }}
              >
                {isDistributing ? (
                  <>
                    <FiRefreshCw className="w-4 h-4 animate-spin" />
                    Distributing...
                  </>
                ) : (
                  <>
                    <FiSend className="w-4 h-4" />
                    Approve & Distribute
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── History Section ────────────────────────────────────────────────────────
function HistorySection({
  history,
  onReDistribute,
  onDelete,
  notification,
}: {
  history: HistoryEntry[]
  onReDistribute: (entry: HistoryEntry) => void
  onDelete: (id: string) => void
  notification: Notification | null
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null)

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-4xl mx-auto px-8 py-8 space-y-6">
        <div>
          <h2 className="font-serif font-bold text-2xl tracking-tight">Content History</h2>
          <p className="text-sm text-muted-foreground mt-1 font-sans">Past pipeline runs and generated content</p>
        </div>

        {notification && (
          <div className={`p-3 border text-sm font-sans ${notification.type === 'success' ? 'bg-green-50 border-green-200 text-green-800' : notification.type === 'error' ? 'bg-red-50 border-red-200 text-red-800' : 'bg-blue-50 border-blue-200 text-blue-800'}`}>
            {notification.message}
          </div>
        )}

        {history.length === 0 ? (
          <div className="border border-border bg-card p-12 text-center">
            <FiCalendar className="w-10 h-10 text-muted-foreground mx-auto mb-4" />
            <h3 className="font-serif font-bold text-lg tracking-tight mb-2">No history yet</h3>
            <p className="text-sm text-muted-foreground font-sans">Generated content will appear here after pipeline runs.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {/* Table header */}
            <div className="grid grid-cols-12 gap-3 px-4 py-2 text-xs font-medium text-muted-foreground uppercase tracking-wider font-sans border-b border-border">
              <div className="col-span-2">Date</div>
              <div className="col-span-4">Video / Transcript</div>
              <div className="col-span-3">Platforms</div>
              <div className="col-span-1">Status</div>
              <div className="col-span-2">Actions</div>
            </div>
            {history.map((entry) => (
              <div key={entry.id} className="border border-border bg-card">
                <div className="grid grid-cols-12 gap-3 px-4 py-3 items-center cursor-pointer hover:bg-secondary/50 transition-colors" onClick={() => setExpandedId(expandedId === entry.id ? null : entry.id)}>
                  <div className="col-span-2 text-xs text-muted-foreground font-sans">{entry.date}</div>
                  <div className="col-span-4 text-sm font-sans truncate text-foreground">{entry.videoName || entry.transcriptPreview}</div>
                  <div className="col-span-3">
                    <div className="flex items-center gap-1">
                      {Array.isArray(entry.platforms) && entry.platforms.map((p, i) => {
                        const pl = PLATFORMS.find(pp => pp.key === p)
                        if (!pl) return null
                        const PIc = pl.icon
                        return <PIc key={i} className="w-3.5 h-3.5 text-muted-foreground" />
                      })}
                    </div>
                  </div>
                  <div className="col-span-1">
                    <StatusBadge status={entry.status} />
                  </div>
                  <div className="col-span-2 flex items-center gap-1">
                    <button onClick={(e) => { e.stopPropagation(); onReDistribute(entry); }} className="p-1 text-muted-foreground hover:text-foreground transition-colors" title="Re-distribute">
                      <FiSend className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={(e) => { e.stopPropagation(); onDelete(entry.id); }} className="p-1 text-muted-foreground hover:text-red-600 transition-colors" title="Delete">
                      <FiTrash2 className="w-3.5 h-3.5" />
                    </button>
                    {expandedId === entry.id ? <FiChevronUp className="w-3.5 h-3.5 text-muted-foreground ml-auto" /> : <FiChevronDown className="w-3.5 h-3.5 text-muted-foreground ml-auto" />}
                  </div>
                </div>
                {expandedId === entry.id && (
                  <div className="px-4 pb-4 border-t border-border pt-4 space-y-3">
                    {PLATFORMS.map((p) => {
                      const pd = entry.content?.[p.key as keyof PipelineResult]
                      if (!pd || typeof pd !== 'object') return null
                      let text = ''
                      if (p.key === 'linkedin') text = (pd as LinkedInData)?.post_content ?? ''
                      else if (p.key === 'substack') text = (pd as SubstackData)?.article_content ?? ''
                      else text = (pd as PlatformCaptionData)?.caption ?? ''
                      const editedText = entry.editedContent?.[p.key]
                      const displayText = editedText ?? text
                      if (!displayText) return null
                      const PIc = p.icon
                      return (
                        <div key={p.key} className="border border-border p-3">
                          <div className="flex items-center gap-2 mb-2">
                            <PIc className="w-4 h-4 text-muted-foreground" />
                            <span className="text-sm font-medium font-sans">{p.name}</span>
                          </div>
                          <div className="text-sm text-foreground font-sans whitespace-pre-wrap">{displayText.length > 300 ? displayText.slice(0, 300) + '...' : displayText}</div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ─── Settings Section ───────────────────────────────────────────────────────
function SettingsSection({
  scheduleData,
  scheduleLoading,
  executionLogs,
  onToggleSchedule,
  onTriggerNow,
  onRefreshSchedule,
  notification,
}: {
  scheduleData: Schedule | null
  scheduleLoading: boolean
  executionLogs: ExecutionLog[]
  onToggleSchedule: () => void
  onTriggerNow: () => void
  onRefreshSchedule: () => void
  notification: Notification | null
}) {
  const [charLimits, setCharLimits] = useState<Record<string, number>>(() => {
    if (typeof window === 'undefined') return { tiktok: 300, instagram: 2200, youtube: 5000, linkedin: 3000, substack: 10000 }
    try {
      const saved = localStorage.getItem(PREFS_KEY)
      if (saved) {
        const parsed = JSON.parse(saved)
        return parsed?.charLimits ?? { tiktok: 300, instagram: 2200, youtube: 5000, linkedin: 3000, substack: 10000 }
      }
    } catch { /* noop */ }
    return { tiktok: 300, instagram: 2200, youtube: 5000, linkedin: 3000, substack: 10000 }
  })

  const savePrefs = useCallback((limits: Record<string, number>) => {
    setCharLimits(limits)
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ charLimits: limits }))
    } catch { /* noop */ }
  }, [])

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-4xl mx-auto px-8 py-8 space-y-8">
        <div>
          <h2 className="font-serif font-bold text-2xl tracking-tight">Settings</h2>
          <p className="text-sm text-muted-foreground mt-1 font-sans">Manage your schedule, preferences, and platform connections</p>
        </div>

        {notification && (
          <div className={`p-3 border text-sm font-sans ${notification.type === 'success' ? 'bg-green-50 border-green-200 text-green-800' : notification.type === 'error' ? 'bg-red-50 border-red-200 text-red-800' : 'bg-blue-50 border-blue-200 text-blue-800'}`}>
            {notification.message}
          </div>
        )}

        {/* Schedule Settings */}
        <div className="border border-border bg-card">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <h3 className="font-serif font-bold text-sm tracking-tight">Schedule Settings</h3>
            <button onClick={onRefreshSchedule} disabled={scheduleLoading} className="p-1.5 text-muted-foreground hover:text-foreground transition-colors">
              <FiRefreshCw className={`w-4 h-4 ${scheduleLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
          <div className="p-5 space-y-4">
            {scheduleLoading && !scheduleData ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <FiRefreshCw className="w-4 h-4 animate-spin" />
                <span className="font-sans">Loading schedule...</span>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider font-sans">Schedule</span>
                    <p className="text-sm font-sans mt-1 text-foreground">
                      {scheduleData?.cron_expression ? cronToHuman(scheduleData.cron_expression) : 'Daily at 9:00 AM'}
                    </p>
                    <p className="text-xs text-muted-foreground font-mono mt-0.5">
                      {scheduleData?.cron_expression ?? '0 9 * * *'}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider font-sans">Timezone</span>
                    <p className="text-sm font-sans mt-1 text-foreground">{scheduleData?.timezone ?? 'America/New_York'}</p>
                  </div>
                  <div>
                    <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider font-sans">Status</span>
                    <div className="flex items-center gap-2 mt-1">
                      <div className={`w-2 h-2 ${scheduleData?.is_active ? 'bg-green-500' : 'bg-yellow-500'}`} />
                      <span className="text-sm font-sans">{scheduleData?.is_active ? 'Active' : 'Paused'}</span>
                    </div>
                  </div>
                  <div>
                    <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider font-sans">Next Run</span>
                    <p className="text-sm font-sans mt-1 text-foreground">
                      {scheduleData?.next_run_time ? new Date(scheduleData.next_run_time).toLocaleString() : 'N/A'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 pt-2 border-t border-border">
                  <button
                    onClick={onToggleSchedule}
                    disabled={scheduleLoading}
                    className="inline-flex items-center gap-2 px-3 py-1.5 text-sm border border-border bg-background text-foreground hover:bg-secondary transition-colors disabled:opacity-50 font-sans"
                  >
                    {scheduleData?.is_active ? (
                      <><FiPause className="w-3.5 h-3.5" /> Pause Schedule</>
                    ) : (
                      <><FiPlay className="w-3.5 h-3.5" /> Resume Schedule</>
                    )}
                  </button>
                  <button
                    onClick={onTriggerNow}
                    disabled={scheduleLoading}
                    className="inline-flex items-center gap-2 px-3 py-1.5 text-sm bg-primary text-primary-foreground hover:opacity-90 transition-colors disabled:opacity-50 font-sans"
                  >
                    <FiPlay className="w-3.5 h-3.5" />
                    Run Now
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Execution History */}
        <div className="border border-border bg-card">
          <div className="px-5 py-4 border-b border-border">
            <h3 className="font-serif font-bold text-sm tracking-tight">Execution History</h3>
          </div>
          <div className="p-5">
            {executionLogs.length === 0 ? (
              <p className="text-sm text-muted-foreground font-sans">No execution logs available.</p>
            ) : (
              <div className="space-y-2">
                {executionLogs.map((log) => (
                  <div key={log.id} className="flex items-center justify-between p-3 border border-border text-sm">
                    <div className="flex items-center gap-3">
                      {log.success ? (
                        <FiCheck className="w-4 h-4 text-green-600" />
                      ) : (
                        <FiX className="w-4 h-4 text-red-600" />
                      )}
                      <span className="font-sans text-foreground">
                        {new Date(log.executed_at).toLocaleString()}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground font-sans">
                      <span>Attempt {log.attempt}/{log.max_attempts}</span>
                      <StatusBadge status={log.success ? 'sent' : 'failed'} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Platform Connections */}
        <div className="border border-border bg-card">
          <div className="px-5 py-4 border-b border-border">
            <h3 className="font-serif font-bold text-sm tracking-tight">Platform Connections</h3>
          </div>
          <div className="p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {PLATFORMS.map((p) => {
              const PIc = p.icon
              return (
                <div key={p.key} className="border border-border p-4 flex items-center gap-3">
                  <PIc className="w-5 h-5 text-muted-foreground" />
                  <div className="flex-1">
                    <span className="text-sm font-sans font-medium text-foreground">{p.name}</span>
                    <p className="text-xs text-muted-foreground font-sans">Configured in Lyzr Studio</p>
                  </div>
                  <div className="w-2 h-2 bg-green-500 flex-shrink-0" />
                </div>
              )
            })}
          </div>
        </div>

        {/* Content Preferences */}
        <div className="border border-border bg-card">
          <div className="px-5 py-4 border-b border-border">
            <h3 className="font-serif font-bold text-sm tracking-tight">Content Preferences</h3>
          </div>
          <div className="p-5 space-y-3">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider font-sans">Character Limits per Platform</span>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {PLATFORMS.map((p) => {
                const PIc = p.icon
                return (
                  <div key={p.key} className="flex items-center gap-3">
                    <PIc className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                    <span className="text-sm font-sans w-20">{p.name}</span>
                    <input
                      type="number"
                      value={charLimits[p.key] ?? 0}
                      onChange={(e) => {
                        const val = parseInt(e.target.value) || 0
                        savePrefs({ ...charLimits, [p.key]: val })
                      }}
                      className="w-24 px-2 py-1 text-sm border border-border bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring font-mono"
                    />
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Main Page ──────────────────────────────────────────────────────────────
export default function Page() {
  // Navigation
  const [activeSection, setActiveSection] = useState<ActiveSection>('dashboard')

  // Sample data toggle
  const [sampleMode, setSampleMode] = useState(false)

  // Transcript input
  const [transcript, setTranscript] = useState('')

  // Generated content
  const [generatedContent, setGeneratedContent] = useState<PipelineResult | null>(null)

  // Platform states
  const [platformStatus, setPlatformStatus] = useState<Record<string, PlatformStatus>>({})
  const [skippedPlatforms, setSkippedPlatforms] = useState<Set<string>>(new Set())
  const [editedContent, setEditedContent] = useState<Record<string, string>>({})

  // Loading states
  const [isGenerating, setIsGenerating] = useState(false)
  const [isDistributing, setIsDistributing] = useState(false)
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)

  // Pipeline status
  const [pipelineStatus, setPipelineStatus] = useState('idle')
  const [lastRunDate, setLastRunDate] = useState<string | null>(null)

  // Notification
  const [notification, setNotification] = useState<Notification | null>(null)

  // Content history
  const [contentHistory, setContentHistory] = useState<HistoryEntry[]>([])

  // Schedule
  const [scheduleData, setScheduleData] = useState<Schedule | null>(null)
  const [scheduleLoading, setScheduleLoading] = useState(false)
  const [executionLogs, setExecutionLogs] = useState<ExecutionLog[]>([])

  // Notification helper
  const showNotification = useCallback((message: string, type: 'success' | 'error' | 'info') => {
    setNotification({ message, type })
    setTimeout(() => setNotification(null), 4000)
  }, [])

  // Load history from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(HISTORY_KEY)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed)) {
          setContentHistory(parsed)
        }
      }
    } catch { /* noop */ }
  }, [])

  // Save history to localStorage
  const saveHistory = useCallback((newHistory: HistoryEntry[]) => {
    setContentHistory(newHistory)
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(newHistory))
    } catch { /* noop */ }
  }, [])

  // Load schedule data
  const loadSchedule = useCallback(async () => {
    setScheduleLoading(true)
    try {
      const result = await listSchedules({ agentId: MANAGER_AGENT_ID })
      if (result.success && Array.isArray(result.schedules) && result.schedules.length > 0) {
        const found = result.schedules.find(s => s.id === SCHEDULE_ID) ?? result.schedules[0]
        setScheduleData(found)
      }
    } catch { /* noop */ }

    try {
      const logsResult = await getScheduleLogs(SCHEDULE_ID, { limit: 10 })
      if (logsResult.success && Array.isArray(logsResult.executions)) {
        setExecutionLogs(logsResult.executions)
      }
    } catch { /* noop */ }
    setScheduleLoading(false)
  }, [])

  useEffect(() => {
    loadSchedule()
  }, [loadSchedule])

  // Toggle skip
  const handleToggleSkip = useCallback((key: string) => {
    setSkippedPlatforms((prev) => {
      const next = new Set(prev)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }, [])

  // Edit content
  const handleEditContent = useCallback((key: string, value: string) => {
    setEditedContent((prev) => ({ ...prev, [key]: value }))
  }, [])

  // Generate content
  const handleGenerate = useCallback(async () => {
    const inputText = sampleMode && !transcript ? SAMPLE_TRANSCRIPT : transcript
    if (!inputText.trim()) return

    setIsGenerating(true)
    setPipelineStatus('running')
    setActiveAgentId(MANAGER_AGENT_ID)
    setGeneratedContent(null)
    setEditedContent({})
    setSkippedPlatforms(new Set())
    setPlatformStatus({})

    try {
      const result = await callAIAgent(inputText, MANAGER_AGENT_ID)
      if (result.success) {
        const rawResult = result?.response?.result
        const data = parseAgentResult(rawResult) as PipelineResult
        if (data) {
          setGeneratedContent(data)
          setPipelineStatus('completed')
          const now = new Date()
          setLastRunDate(now.toLocaleString())

          // Set all platform statuses to pending
          const statuses: Record<string, PlatformStatus> = {}
          PLATFORMS.forEach(p => { statuses[p.key] = 'pending' })
          setPlatformStatus(statuses)

          showNotification('Content generated successfully for all platforms.', 'success')
        } else {
          setPipelineStatus('error')
          showNotification('Failed to parse the agent response. Please try again.', 'error')
        }
      } else {
        setPipelineStatus('error')
        showNotification(result.error ?? 'Failed to generate content. Please try again.', 'error')
      }
    } catch (err) {
      setPipelineStatus('error')
      showNotification('An unexpected error occurred. Please try again.', 'error')
    }

    setActiveAgentId(null)
    setIsGenerating(false)
  }, [transcript, sampleMode, showNotification])

  // Distribute content
  const handleDistribute = useCallback(async () => {
    const contentSource = generatedContent ?? (sampleMode ? SAMPLE_PIPELINE_RESULT : null)
    if (!contentSource) return

    setIsDistributing(true)
    setActiveAgentId(DISTRIBUTION_AGENT_ID)

    // Build content package for distribution
    const contentPackage: Record<string, any> = {}
    PLATFORMS.forEach((p) => {
      if (skippedPlatforms.has(p.key)) return
      const pd = contentSource[p.key as keyof PipelineResult]
      if (!pd || typeof pd !== 'object') return

      if (p.key === 'linkedin') {
        const ld = pd as LinkedInData
        contentPackage[p.key] = {
          post_content: editedContent[p.key] ?? ld?.post_content ?? '',
          cta: ld?.cta ?? '',
        }
      } else if (p.key === 'substack') {
        const sd = pd as SubstackData
        contentPackage[p.key] = {
          headline: sd?.headline ?? '',
          article_content: editedContent[p.key] ?? sd?.article_content ?? '',
          subscriber_cta: sd?.subscriber_cta ?? '',
        }
      } else {
        const cd = pd as PlatformCaptionData
        contentPackage[p.key] = {
          caption: editedContent[p.key] ?? cd?.caption ?? '',
          hashtags: Array.isArray(cd?.hashtags) ? cd.hashtags : [],
        }
      }
    })

    try {
      const distMessage = `Distribute the following content to platforms: ${JSON.stringify(contentPackage)}`
      const result = await callAIAgent(distMessage, DISTRIBUTION_AGENT_ID)

      if (result.success) {
        const rawResult = result?.response?.result
        const data = parseAgentResult(rawResult) as DistributionResult

        if (data && Array.isArray(data?.platforms)) {
          const newStatuses: Record<string, PlatformStatus> = { ...platformStatus }
          data.platforms.forEach((dp) => {
            const pName = (dp?.platform ?? '').toLowerCase()
            const matchedPlatform = PLATFORMS.find(p => p.key === pName || p.name.toLowerCase() === pName)
            if (matchedPlatform) {
              const s = (dp?.status ?? '').toLowerCase()
              if (s === 'sent' || s === 'success') newStatuses[matchedPlatform.key] = 'sent'
              else if (s === 'failed' || s === 'error') newStatuses[matchedPlatform.key] = 'failed'
              else if (s === 'skipped') newStatuses[matchedPlatform.key] = 'pending'
              else newStatuses[matchedPlatform.key] = 'sent'
            }
          })
          setPlatformStatus(newStatuses)
          showNotification(`Distribution ${data.distribution_status ?? 'completed'}. Check platform statuses below.`, 'success')
        } else {
          // If no structured platforms, mark all as sent
          const newStatuses: Record<string, PlatformStatus> = { ...platformStatus }
          PLATFORMS.forEach(p => {
            if (!skippedPlatforms.has(p.key)) {
              newStatuses[p.key] = 'sent'
            }
          })
          setPlatformStatus(newStatuses)
          showNotification('Content distributed to all selected platforms.', 'success')
        }

        // Save to history
        const historyEntry: HistoryEntry = {
          id: Date.now().toString(),
          date: new Date().toLocaleDateString(),
          videoName: contentSource.video_name ?? '',
          transcriptPreview: transcript.slice(0, 100) || 'Transcript',
          platforms: PLATFORMS.filter(p => !skippedPlatforms.has(p.key)).map(p => p.key),
          status: 'sent',
          content: contentSource,
          editedContent: { ...editedContent },
        }
        const newHistory = [historyEntry, ...contentHistory]
        saveHistory(newHistory)
      } else {
        showNotification(result.error ?? 'Distribution failed. Please try again.', 'error')
        const newStatuses: Record<string, PlatformStatus> = { ...platformStatus }
        PLATFORMS.forEach(p => {
          if (!skippedPlatforms.has(p.key)) {
            newStatuses[p.key] = 'failed'
          }
        })
        setPlatformStatus(newStatuses)
      }
    } catch {
      showNotification('An unexpected error occurred during distribution.', 'error')
    }

    setActiveAgentId(null)
    setIsDistributing(false)
  }, [generatedContent, sampleMode, skippedPlatforms, editedContent, platformStatus, transcript, contentHistory, saveHistory, showNotification])

  // Re-distribute from history
  const handleReDistribute = useCallback(async (entry: HistoryEntry) => {
    setGeneratedContent(entry.content)
    setEditedContent(entry.editedContent ?? {})
    const statuses: Record<string, PlatformStatus> = {}
    PLATFORMS.forEach(p => { statuses[p.key] = 'pending' })
    setPlatformStatus(statuses)
    setSkippedPlatforms(new Set())
    setActiveSection('dashboard')
    showNotification('Content loaded from history. Review and click Approve & Distribute.', 'info')
  }, [showNotification])

  // Delete history entry
  const handleDeleteHistory = useCallback((id: string) => {
    const newHistory = contentHistory.filter(h => h.id !== id)
    saveHistory(newHistory)
    showNotification('History entry deleted.', 'info')
  }, [contentHistory, saveHistory, showNotification])

  // Toggle schedule
  const handleToggleSchedule = useCallback(async () => {
    if (!scheduleData) return
    setScheduleLoading(true)
    try {
      if (scheduleData.is_active) {
        await pauseSchedule(scheduleData.id)
      } else {
        await resumeSchedule(scheduleData.id)
      }
      // Always refresh the full schedule list after toggle
      const result = await listSchedules({ agentId: MANAGER_AGENT_ID })
      if (result.success && Array.isArray(result.schedules) && result.schedules.length > 0) {
        const found = result.schedules.find(s => s.id === SCHEDULE_ID) ?? result.schedules[0]
        setScheduleData(found)
      }
      showNotification(`Schedule ${scheduleData.is_active ? 'paused' : 'resumed'} successfully.`, 'success')
    } catch {
      showNotification('Failed to update schedule. Please try again.', 'error')
    }
    setScheduleLoading(false)
  }, [scheduleData, showNotification])

  // Trigger schedule now
  const handleTriggerNow = useCallback(async () => {
    setScheduleLoading(true)
    try {
      const result = await triggerScheduleNow(SCHEDULE_ID)
      if (result.success) {
        showNotification('Pipeline triggered successfully. Results will appear shortly.', 'success')
      } else {
        showNotification(result.error ?? 'Failed to trigger pipeline.', 'error')
      }
    } catch {
      showNotification('Failed to trigger pipeline. Please try again.', 'error')
    }
    setScheduleLoading(false)
  }, [showNotification])

  // Toggle sample mode
  const handleToggleSample = useCallback(() => {
    setSampleMode(prev => !prev)
  }, [])

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-background text-foreground flex font-sans">
        <Sidebar
          activeSection={activeSection}
          onNavigate={setActiveSection}
          scheduleActive={scheduleData ? scheduleData.is_active : null}
        />
        <main className="flex-1 flex flex-col min-h-screen">
          {activeSection === 'dashboard' && (
            <DashboardSection
              transcript={transcript}
              setTranscript={setTranscript}
              generatedContent={generatedContent}
              isGenerating={isGenerating}
              isDistributing={isDistributing}
              onGenerate={handleGenerate}
              onDistribute={handleDistribute}
              platformStatus={platformStatus}
              skippedPlatforms={skippedPlatforms}
              onToggleSkip={handleToggleSkip}
              editedContent={editedContent}
              onEditContent={handleEditContent}
              pipelineStatus={pipelineStatus}
              lastRunDate={lastRunDate}
              activeAgentId={activeAgentId}
              notification={notification}
              sampleMode={sampleMode}
              onToggleSample={handleToggleSample}
            />
          )}
          {activeSection === 'history' && (
            <HistorySection
              history={contentHistory}
              onReDistribute={handleReDistribute}
              onDelete={handleDeleteHistory}
              notification={notification}
            />
          )}
          {activeSection === 'settings' && (
            <SettingsSection
              scheduleData={scheduleData}
              scheduleLoading={scheduleLoading}
              executionLogs={executionLogs}
              onToggleSchedule={handleToggleSchedule}
              onTriggerNow={handleTriggerNow}
              onRefreshSchedule={loadSchedule}
              notification={notification}
            />
          )}
        </main>
      </div>
    </ErrorBoundary>
  )
}

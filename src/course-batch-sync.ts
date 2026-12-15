import type {PluginClient} from '@host/plugin-sdk'
import type {Result} from '@host/shared/accounts'
import type {CaptureOptions, CapturedResponse} from '@host/shared/plugin-access'
import type {TimetableAPI} from '@host/shared/timetable'
import {parseLessons} from './course-planner-data'
import type {CourseBatch} from './shared/course-planner'

export interface CoursePlannerTimetableAPI extends TimetableAPI {
    courseBatch(): Promise<Result<CourseBatch>>
}

const courseOrigin = 'https://xk.fudan.edu.cn'
const assetOrigin = 'https://cdn-fudan.demo.supwisdom.com'
const capture: CaptureOptions = {
    rules: [
        {
            name: 'catalog',
            urlPattern: `${courseOrigin}/api/v1/student/course-select/query-lesson/*`,
            method: 'POST'
        },
        {
            name: 'selected',
            urlPattern: `${courseOrigin}/api/v1/student/course-select/selected-lessons/*`,
            method: 'GET'
        }
    ],
    multiple: true,
    timeoutMs: 300_000
}

type JsonObject = Record<string, unknown>

function asObject(value: unknown): JsonObject | null {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null
}

function asHits(value: CapturedResponse | CapturedResponse[] | null | undefined): CapturedResponse[] {
    if (!value) return []
    return Array.isArray(value) ? value : [value]
}

function unwrapEnvelope(body: unknown): unknown {
    const obj = asObject(body)
    if (!obj) return body
    if (obj.result) {
        const message = typeof obj.message === 'string' && obj.message.trim()
            ? obj.message.trim()
            : '学校暂未允许查询该选课批次。'
        throw new Error(message)
    }
    return Object.hasOwn(obj, 'data') ? obj.data : body
}

function extractTurnId(hits: CapturedResponse[]): string {
    for (const hit of hits) {
        const queryMatch = hit.url.match(/\/query-lesson\/\d+\/(\d+)/)
        if (queryMatch) return queryMatch[1]
        const selectedMatch = hit.url.match(/\/selected-lessons\/(\d+)\/\d+/)
        if (selectedMatch) return selectedMatch[1]
    }
    return ''
}

function extractBatchMeta(rows: unknown[], turnId: string) {
    let semesterId = ''
    let label = ''
    for (const item of rows) {
        const outer = asObject(item)
        const row = asObject(outer?.lesson) ?? outer
        if (!row) continue
        const semester = asObject(row.semester)
        if (!semesterId && semester && (typeof semester.id === 'string' || typeof semester.id === 'number')) {
            semesterId = String(semester.id)
        }
        if (!label) {
            const turn = asObject(row.turn)
            const turnName = turn?.nameZh ?? turn?.name ?? row.turnName
            const semName = semester?.nameZh ?? semester?.name
            if (typeof turnName === 'string' && turnName.trim()) label = turnName.trim()
            else if (typeof semName === 'string' && semName.trim()) label = semName.trim()
        }
        if (semesterId && label) break
    }
    const id = [semesterId, turnId].filter(Boolean).join('-') || 'course-batch'
    return {
        id,
        label: label || (turnId ? `选课批次 ${turnId}` : '当前选课批次')
    }
}

export async function syncCourseBatch(client: PluginClient): Promise<Result<CourseBatch>> {
    let sessionId = ''
    try {
        const opened = await client.browser.open({
            url: `${courseOrigin}/`,
            title: '复旦选课 · 选择同步批次',
            allowedOrigins: [courseOrigin, assetOrigin],
            auth: 'fudan-uis',
            capture
        })
        sessionId = opened.sessionId
        const captured = await client.browser.captureResponses(sessionId, capture)
        const catalogHits = asHits(captured.catalog)
        const selectedHits = asHits(captured.selected)

        const catalogRows: unknown[] = []
        let catalogError: Error | null = null
        let hasValidCatalog = false
        for (const hit of catalogHits) {
            try {
                const data = unwrapEnvelope(hit.body)
                const dataObj = asObject(data)
                const rows = Array.isArray(dataObj?.lessons)
                    ? dataObj.lessons
                    : Array.isArray(data)
                        ? data
                        : null
                if (!rows) continue
                hasValidCatalog = true
                catalogRows.push(...rows)
            } catch (error) {
                catalogError = error instanceof Error ? error : new Error('无法识别本批次的课程清单。')
            }
        }
        if (!hasValidCatalog) {
            throw catalogError ?? new Error('无法识别本批次的课程清单。')
        }

        let selectedRows: unknown[] | null = null
        let selectedError: Error | null = null
        for (const hit of selectedHits) {
            try {
                const data = unwrapEnvelope(hit.body)
                if (Array.isArray(data)) selectedRows = data
            } catch (error) {
                selectedError = error instanceof Error ? error : new Error('无法识别本批次的已选课程。')
            }
        }
        if (!selectedRows) {
            throw selectedError ?? new Error('无法识别本批次的已选课程。')
        }

        const turnId = extractTurnId([...catalogHits, ...selectedHits])
        const meta = extractBatchMeta([...selectedRows, ...catalogRows], turnId)
        return {
            ok: true,
            data: {
                id: meta.id,
                label: meta.label,
                lessons: parseLessons(catalogRows, false),
                selected: parseLessons(selectedRows, true)
            }
        }
    } catch (error) {
        return {
            ok: false,
            error: error instanceof Error ? error.message : '选课批次同步失败。'
        }
    } finally {
        if (sessionId) await client.browser.close(sessionId).catch(() => undefined)
    }
}

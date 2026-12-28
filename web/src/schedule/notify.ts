import { useEffect } from 'react'
import { planReminders, type Reminder } from './reminders'
import { schedule } from './store'
import type { Meeting } from './meeting'

export const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window

export async function askToNotify(): Promise<NotificationPermission | 'unsupported'> {
  if (!notificationsSupported()) return 'unsupported'
  if (Notification.permission !== 'default') return Notification.permission
  try {
    return await Notification.requestPermission()
  } catch {
    return 'denied'
  }
}

async function show({ key, title, body }: Reminder) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    if (reg) return void (await reg.showNotification(title, { body, tag: key, icon: `${import.meta.env.BASE_URL}icon-192.png` }))
  } catch {
    /* fall through to a page notification */
  }
  try {
    new Notification(title, { body })
  } catch {
    /* some browsers only notify from a service worker */
  }
}

/** Fires class reminders while Classmap is open, one timer at a time. Classes that start together are said together. */
export function useClassReminders(meetings: Meeting[], holidays: Set<string> | null, lead: number | null, onShown: (text: string) => void) {
  useEffect(() => {
    if (lead === null || !holidays || !meetings.length) return
    let timer: number | undefined
    const arm = () => {
      const plan = planReminders(meetings, Date.now(), holidays, lead, new Set(schedule.reminders.sent))
      const due = plan.filter((r) => r.at === plan[0].at)
      if (!due.length) return
      timer = window.setTimeout(() => {
        for (const r of due) {
          schedule.markSent(r.key)
          if (notificationsSupported() && Notification.permission === 'granted') void show(r)
        }
        onShown(due.map((r) => `${r.title}. ${r.body}`).join(' '))
        arm()
      }, Math.max(0, due[0].at - Date.now()))
    }
    arm()
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetings, holidays, lead])
}

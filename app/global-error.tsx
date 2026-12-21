'use client'

import Link from 'next/link'

import './globals.css'
import './styles/components.css'
import './styles/pages.css'
import './styles/arcade-v4.css'
import './styles/quest-console.css'

/**
 * Root error boundary (replaces the root layout when it fails). It ships its
 * own html/body document, the Thai message, a retry action and links home.
 * Global styles are imported here because the root layout does not wrap it.
 */
export default function GlobalError({
  error,
  reset,
  retry,
}: {
  error: Error & { digest?: string }
  reset?: () => void
  retry?: () => void
}) {
  const recover = retry ?? reset
  return (
    <html lang="th">
      <body>
        <main className="ppg-page-wrap" data-ppg-error="global">
          <section aria-label="เกิดข้อผิดพลาด">
            <div role="alert">
              <header className="ppg-chapter-head">
                <h1 className="ppg-heading ppg-heading-text">เกิดข้อผิดพลาดในการแสดงหน้านี้</h1>
              </header>
              <p className="ppg-card-text">ระบบไม่สามารถแสดงเนื้อหาส่วนนี้ได้ กรุณาลองอีกครั้ง</p>
              {error?.digest ? <p className="ppg-card-text">รหัสอ้างอิง: {error.digest}</p> : null}
            </div>
            {recover
              ? (
                <p>
                  <button type="button" className="ppg-cta" onClick={() => recover()}>
                    ลองอีกครั้ง
                  </button>
                </p>
              )
              : null}
            <p>
              <Link className="ppg-link" href="/" prefetch={false}>กลับหน้าแรก</Link>
            </p>
            <p>
              <Link className="ppg-link" href="/course" prefetch={false}>กลับไปที่แผนที่หลักสูตร</Link>
            </p>
          </section>
        </main>
      </body>
    </html>
  )
}

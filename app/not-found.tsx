import Link from 'next/link'

/**
 * LEARN-04: the root Thai 404 for paths that match no route at all (including
 * unknown paths the middleware rewrites under `/th`). It sits outside the
 * locale layout, so the copy is inline Thai and the links use plain anchors.
 */

export default function RootNotFound() {
  return (
    <main className="ppg-page-wrap" data-ppg-not-found="true">
      <section aria-label="ไม่พบหน้านี้">
        <header className="ppg-chapter-head">
          <h1 className="ppg-heading ppg-heading-text">ไม่พบหน้านี้</h1>
        </header>
        <p className="ppg-card-text">ลิงก์อาจไม่ถูกต้องหรือไม่มีเนื้อหานี้แล้ว กลับไปที่แผนที่หลักสูตรหรือหน้าแรกได้</p>
        <p>
          <Link className="ppg-link" href="/course" prefetch={false}>กลับไปที่แผนที่หลักสูตร</Link>
        </p>
        <p>
          <Link className="ppg-link" href="/" prefetch={false}>กลับหน้าแรก</Link>
        </p>
      </section>
    </main>
  )
}

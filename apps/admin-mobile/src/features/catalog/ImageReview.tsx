import { useEffect, useState } from 'react';
import { Alert, Button, Container, Group, Paper, SegmentedControl, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { observer } from 'mobx-react-lite';
import { ACCESS_TOKEN_KEY, adminSessionStore } from '../../stores/admin-session.store.js';
import { auditProductThumbnails, backfillProductThumbnails, type ImageSample } from './backfill-product-thumbnails.js';

const labels = { original: 'מקור', web: 'תצוגה מוגדלת', thumbnail: 'ממוזערת' };
type Size = keyof typeof labels;
const sizes: Size[] = ['original', 'web', 'thumbnail'];

function LocalImage({ blob, label, edge }: { blob: Blob; label: string; edge: number }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const local = URL.createObjectURL(blob);
    setUrl(local);
    return () => URL.revokeObjectURL(local);
  }, [blob]);
  return <Stack gap="xs">
    <Text fw={600}>{label} · <bdi>{(blob.size / 1000).toFixed(1)} KB</bdi></Text>
    {url && <img src={url} alt={label} style={{ width: '100%', maxWidth: edge, height: 'auto', marginInline: 'auto' }} />}
  </Stack>;
}

function Comparison({ sample, position }: { sample: ImageSample; position: number }) {
  const [size, setSize] = useState<Size | 'all'>('all');
  return <Paper component="section" withBorder p="md">
    <Stack>
      <Group justify="space-between">
        <Title order={2} size="h3">תמונה {position}</Title>
        <SegmentedControl size="xs" aria-label={'בחירת תצוגה לתמונה ' + position} value={size} onChange={value => setSize(value as Size | 'all')}
          data={[{ value: 'all', label: 'השוואה' }, ...sizes.map(value => ({ value, label: labels[value] }))]} />
      </Group>
      <SimpleGrid cols={size === 'all' ? { base: 1, sm: 3 } : 1}>
        {sizes.filter(key => size === 'all' || key === size).map(key =>
          <LocalImage key={key} label={labels[key]} blob={sample[key]} edge={key === 'thumbnail' ? 480 : 1600} />)}
      </SimpleGrid>
    </Stack>
  </Paper>;
}

type Batch = Awaited<ReturnType<typeof import('./thumbnail-batch.js').prepareBatch>>;

function ThumbnailMaintenance() {
  const [count, setCount] = useState(0);
  const [backup, setBackup] = useState<Batch>();
  const [downloaded, setDownloaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);
  const [message, setMessage] = useState('');
  const [download, setDownload] = useState('');
  useEffect(() => {
    if (!backup) return;
    const url = URL.createObjectURL(backup.archive);
    setDownload(url);
    return () => URL.revokeObjectURL(url);
  }, [backup]);

  async function run() {
    if (busy) return;
    setBusy(true);
    try {
      if (!count) {
        const report = await backfillProductThumbnails();
        setCount(report.candidates);
        setMessage('תמונות מוצר שממתינות לגרסה ממוזערת: ' + report.candidates);
      } else if (!backup) {
        setMessage('מכין גיבוי…');
        const { prepareBatch } = await import('./thumbnail-batch.js');
        const batch = await prepareBatch(count, n => setMessage('הכנת גיבוי: ' + n + ' מתוך ' + count));
        setBackup(batch);
        setMessage('הגיבוי נבדק. הורידו את קובץ ה־ZIP לפני השמירה. המקורות נשמרים גם במערכת.');
      } else if (downloaded) {
        setMessage('שומר גרסאות ממוזערות…');
        const result = await backup.save(n => setMessage('נשמרו ' + n + ' מתוך ' + count));
        setMessage('אומתו ' + result.count + ' תמונות מוצר. משקל המקורות ' + (backup.originalBytes / 1e6).toFixed(2) +
          ' MB ומשקל הממוזערות ' + (result.thumbnailBytes / 1000).toFixed(1) + ' KB.');
        setFinished(true);
      }
    } catch {
      setMessage(backup ? 'האימות לא הושלם. ייתכן שחלק מהתמונות נשמרו. רעננו וספרו שוב.'
        : 'לא ניתן להשלים את הבדיקה. ודאו שכל תמונות המוצר זמינות ונסו שוב.');
      if (backup) setFinished(true);
    } finally { setBusy(false); }
  }

  return <Stack gap="xs">
    <Group>
      {backup && download && <Button component="a" href={download} download={'product-originals-' + Date.now() + '.zip'}
        onClick={() => setDownloaded(true)} variant="light">הורדת גיבוי המקורות</Button>}
      {!finished && <Button variant={backup ? 'filled' : 'light'} loading={busy}
        disabled={Boolean(backup && !downloaded)} onClick={run}>
        {backup ? 'שמירת ' + count + ' תמונות ממוזערות' : count ? 'הכנת גיבוי מקומי' : 'ספירת תמונות מוצר להמרה'}
      </Button>}
    </Group>
    <Text role="status">{message}</Text>
  </Stack>;
}

const ImageReview = observer(function ImageReview() {
  const [images, setImages] = useState<ImageSample[]>([]);
  const [complete, setComplete] = useState(false);
  const [checking, setChecking] = useState(false);
  const [audit, setAudit] = useState('');
  const [notice, setNotice] = useState('מכין עד שלוש תמונות להשוואה…');
  const session = adminSessionStore.accessToken;
  async function verify() {
    setChecking(true);
    setAudit('בודק את הקישורים ופותח את הקבצים מהאחסון…');
    try {
      const report = await auditProductThumbnails();
      const valid = 'אומתו ' + report.verified + ' מתוך ' + report.total + ' תמונות מוצר.';
      const issues = ' ממתינות להמרה: ' + report.pending + '. כשלים: ' + report.failed + '.';
      const details = ' משקל הממוזערות התקינות: ' + (report.bytes / 1000).toFixed(1) +
        ' KB. הקובץ הגדול ביותר: ' + (report.largest / 1000).toFixed(1) + ' KB. עד ' + report.maxEdge + ' פיקסלים בצלע הארוכה.';
      setAudit(valid + issues + (report.verified ? details : ''));
    } catch {
      setAudit('בדיקת הקבצים נקטעה. יש לבדוק את החיבור לשרת ולנסות שוב.');
    } finally { setChecking(false); }
  }
  useEffect(() => {
    let active = true;
    const onStorage = (event: StorageEvent) => {
      if (event.storageArea !== window.localStorage || (event.key !== null && event.key !== ACCESS_TOKEN_KEY)) return;
      if (window.localStorage.getItem(ACCESS_TOKEN_KEY) !== session) {
        active = false;
        setImages([]);
        window.location.reload();
      }
    };
    window.addEventListener('storage', onStorage);
    // StrictMode repeats effects on mount. Start only the active run.
    const timer = setTimeout(async () => {
      if (!active || !session) return;
      try {
        const report = await backfillProductThumbnails({
          sample: true, limit: 3,
          onImage: item => { if (active) setImages(previous => [...previous, item]); },
        });
        if (!active) return;
        const failed = report.results.filter(row => row.outcome !== 'sample').length;
        if (!report.thumbnailSupported) setNotice('השרת לא דיווח על תמיכה בממוזערות. יש לבדוק את החיבור.');
        else if (!report.results.length) {
          setComplete(true);
          setNotice(report.candidates ? 'לא נמצאו תמונות שאפשר להציג במדגם.' : 'הסריקה הסתיימה. אין תמונות מוצר בתור להמרה. אפשר לאמת את הקבצים שכבר נשמרו.');
        }
        else setNotice(failed ? 'מספר התמונות שלא ניתן להציג במדגם הוא ' + failed : '');
      } catch {
        if (active) setNotice('טעינת המדגם נכשלה. בדקו את החיבור לשרת ונסו שוב.');
      }
    }, 0);
    return () => { active = false; clearTimeout(timer); window.removeEventListener('storage', onStorage); };
  }, [session]);
  return <Container component="main" size="xl" dir="rtl" py="xl">
    <Stack>
      <Group justify="space-between">
        <Title order={1} size="h2">השוואת תמונות מוצר</Title>
        <Button component="a" href="/" variant="subtle">חזרה לניהול</Button>
      </Group>
      <Text>בחרו גרסה כדי להגדיל אותה ולבדוק צבע, חדות ושקיפות. ההשוואה והכנת הגיבוי מתבצעות בדפדפן. השמירה מקשרת תמונות ממוזערות בלבד.</Text>
      {notice && <Alert role="status">{notice}</Alert>}
      {session && complete && <Group>
        <Button variant="light" loading={checking} onClick={verify}>אימות תמונות מהאחסון</Button>
        <Text role="status">{audit}</Text>
      </Group>}
      {session && !notice && <ThumbnailMaintenance />}
      {session && images.map((sample, i) => <Comparison key={sample.imageId} sample={sample} position={i + 1} />)}
    </Stack>
  </Container>;
});

export default ImageReview;

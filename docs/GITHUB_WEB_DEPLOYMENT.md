# העלאת ZIS דרך אתר GitHub — מדריך לבעלת האתר

עדכון 20.12.2026: `INVENTORY_ENABLED` הוא GitHub Actions Variable אופציונלי; בפריסה הקרובה יש להשאירו `false` או ללא ערך. בעתיד, לפני הפעלה, לבצע ספירה והתאמת הזמנות, להגדיר `INVENTORY_BASELINE_AT` בנקודת ההתחלה המתועדת עם אזור זמן, ואז `INVENTORY_ENABLED=true` ולפרוס את שלושת הרכיבים יחד. ההגדרות כבר מחוברות ל־Compose ול־workflow בקוד המקומי; פריסה בפועל טרם אומתה. [הוראות מעבר ובדיקות](INVENTORY_AND_STATUS.md).

[אינדקס](PLAN_INDEX.md) · [פקודות הרצה והעלאה לפי הסדר](../פקודות%20הרצה.md) · [מדיניות ענפים](PRODUCTION_GIT_BRANCHES.md) · [תשלום iCredit](ICREDIT_PAYMENT.md) · [נושאים פתוחים](OPEN_ISSUES.md).

עודכן ב־14.12.2026 לפי קובצי ה־workflow במאגר. זהו מדריך לפעולות אחרי פתיחת PR **מענף העבודה ישירות אל `production`**, ואז באתר GitHub. כתובת המאגר: [ChannaDantziger/zis](https://github.com/ChannaDantziger/zis). אין צורך להריץ Docker במחשב האישי: GitHub Actions בונה את התמונות, ו־Hostinger מושך אותן אם הפריסה מופעלת. יש לעצור לפני מיזוג ל־`production` עד שהגרסה מוכנה לשחרור.

## מסלול קצר

```text
ענף העבודה — commit ו־push
            ↓
פקודת gh — PR ישירות אל production
            ↓
בדיקת ה־PR, בדיקות CI ואישור באתר GitHub
            ↓
עצירה כאן עד שהאתר מוכן לשחרור
            ↓
מיזוג אל production
            ↓
GitHub Actions — בניית תמונות Docker
            ↓
Hostinger — פריסה, אם HOSTINGER_DEPLOY_ENABLED=true
            ↓
בדיקת החנות והניהול באתר
```

`production` מפעיל את [workflow הפרסום והפריסה](../.github/workflows/deploy.yml) אחרי מיזוג. PR ישיר מתאים רק אם כל הקומיטים בענף העבודה מוכנים לשחרור; אם יש בו שינויים נוספים, עוצרים ומכינים ענף שחרור שכולל רק את הקומיטים שאושרו.

## 1. לפני הפקודה במחשב

1. ודאי שהשינוי הסתיים, נבדק, נעשה לו commit ו־push לענף העבודה, למשל `codex/admin-simplification`. שינויים שנשארו רק במחשב אינם מופיעים באתר GitHub.
2. בדקי באתר שהקומיט האחרון וכל הקומיטים והקבצים בענף הם אלו שהתכוונת להעלות ל־`production`. שינויים שנשארו רק במחשב אינם נכללים ב־PR.
3. הריצי את הפקודה הבאה **ב־PowerShell**, מתיקיית המאגר:

```powershell
gh pr create --base production --head (git branch --show-current) --fill
```

`--fill` ממלא כותרת ותיאור מהקומיטים. הפקודה פותחת PR בלבד: היא אינה ממזגת ואינה פורסת. שמרי את הקישור ל־PR שהפקודה מחזירה, ואז בדקי וערכי את הכותרת והתיאור באתר.

## 2. אחרי הפקודה — בדיקת ה־PR באתר GitHub

1. פתחי את הקישור שהפקודה החזירה, או היכנסי למאגר → **Pull requests** ובחרי את ה־PR החדש. ודאי שמוצג `base: production` ו־`compare:` ענף העבודה הנכון; `base` הוא היעד.
2. פתחי **Commits** ו־**Files changed**. ודאי שכל הקומיטים והקבצים מוכנים לשחרור. ערכי את הכותרת והתיאור שמילא `--fill`: מה השתנה, אילו בדיקות עברו, מה עדיין לא אומת, השלכות מסד נתונים/תצורה ודרך חזרה. אם מופיעים שינויים לא רצויים, עצרי לפני merge.
3. המתיני ל־**Checks**: ה־workflow [Verify Docker images](../.github/workflows/ci.yml) מריץ **API tests** ובונה שלוש תמונות Docker עבור PR ל־`production`. בדקי שכל הבדיקות עברו; בניית Docker מוצלחת אינה מעידה לבדה על מסלול רכישה תקין.
4. אם בדיקה נכשלה, פתחי את ה־job וקראי את שלב הכשל; תקני ודחפי לענף המקור והמתיני להרצה חדשה. אם GitHub מציע **Update branch**, אפשר להשתמש בו כשאין התנגשות ואז לבדוק שוב את השינויים ואת ה־Checks. אם יש התנגשות, פתרי אותה לפני מיזוג. [עדכון ענף PR — GitHub](https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/keeping-your-pull-request-in-sync-with-the-base-branch).
5. אם האתר עדיין בעבודה, אפשר להשאיר את ה־PR פתוח או להפוך אותו ל־**Draft**. אין למזג ל־`production` עד שהגרסה מוכנה. [טיוטת PR — GitHub](https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/creating-a-pull-request).

## 3. כשהגרסה מוכנה — מיזוג אל production

1. בדקי שוב שה־PR מציג `base: production`, שהשינויים מוכנים וש־**API tests** ו־**build** ירוקים. בדקי שב־GitHub → **Settings → Secrets and variables → Actions → Variables** הערך של `HOSTINGER_DEPLOY_ENABLED` תואם את כוונתך: `true` מפעיל פריסה ל־Hostinger אחרי publish; ערך אחר גורם ל־job הפריסה להידלג. בדקי את **שמות** ההגדרות והסודות הנדרשים בלבד; אל תעתיקי ערכי סוד למסמך או לצ׳אט.
2. לפני שחרור שינויי קטלוג ומארזים, בדקי בתהליך DB המאושר את מצב [מיגרציות 024 ו־025](../zis-db/README.md); הקוד החדש דורש אותן בסדר הזה, והן אינן מופעלות ב־GitHub Actions. תשלום iCredit בפריסה הנוכחית מוגדר ל־Sandbox בלבד (`ICREDIT_LIVE_ENABLED=false` ב־[Compose](../deploy/compose.hostinger.yml)). בדקי ש־`ICREDIT_MODE` נשאר `test` לניסוי. הודעת הצלחה בדף התשלום אינה הוכחה שההזמנה עודכנה; מצב תשלום ומלאי דורשים אימות ב־ZIS. [פערי תשלום פתוחים](ICREDIT_PAYMENT.md).
3. רק כשהגרסה אושרה לשחרור לחצי **Merge pull request → Confirm merge** אל `production`. **זהו שלב הפריסה:** push ל־`production` מפעיל את workflow הפרסום אוטומטית. אין צורך בלחיצה ידנית נוספת על **Run workflow** לריצה רגילה.

## 4. מעקב אחרי Docker ו־Hostinger

1. היכנסי ל־**Actions → Publish and deploy ZIS** ופתחי את הריצה שנוצרה מה־merge האחרון ל־`production`. ודאי שהענף וה־commit המוצגים תואמים ל־PR שמוזג. [צפייה בריצות — GitHub](https://docs.github.com/en/actions/how-tos/monitor-workflows/view-workflow-run-history).
2. **publish** בונה את `api`, `storefront` ו־`admin`, ודוחף את שלוש התמונות ל־GHCR. **deploy** שולח את מזהי התמונות ל־Hostinger רק אם `HOSTINGER_DEPLOY_ENABLED=true`; לאחר מכן ה־workflow בודק HTTPS ו־`/api/health/ready` בשתי הכתובות.
3. אם `publish` או `deploy` נכשלו, פתחי את ה־job האדום וראי את השגיאה. אם `deploy` מסומן **Skipped**, בדקי קודם את המשתנה מהשלב הקודם. אל תריצי שוב פריסה בלי להבין מה נכשל. הפעלה ידנית, כאשר היא נדרשת במפורש, נעשית ב־**Actions → Publish and deploy ZIS → Run workflow → Branch: production**. [הרצה ידנית — GitHub](https://docs.github.com/en/actions/how-tos/manage-workflow-runs).
4. לאחר ריצה ירוקה בדקי ב־Hostinger שהשירותים `api`, `storefront` ו־`admin` פועלים. פתחי את אתר החנות ואת הניהול ב־HTTPS, בדקי טעינה, קטלוג, מארזים והתחברות מורשית. בדיקת הזמנה ותשלום Sandbox יוצרת נתונים ועלולה לשנות מלאי; בצעי אותה רק כשיעד המסד ידוע ונתוני הבדיקה מאושרים. אין להריץ מיגרציות אוטומטית: אם נדרשת מיגרציה, בעלת תפקיד מורשית מבצעת אותה ידנית בתהליך המאושר.
5. שמרי לעצמך קישור לריצת Actions, מזהה commit ושלושת image digests מתוך **Job summary**, ואת תוצאות בדיקת האתר. ריצה ירוקה מוכיחה בנייה ו־readiness; היא אינה מוכיחה שתשלום, מלאי ותפעול עובדים מקצה לקצה.

## אם GitHub מציג הודעה לא צפויה

| הודעה או מצב | מה לבדוק |
|---|---|
| **No commits between** | בדקי ש־`compare` הוא ענף עם קומיט חדש שכבר נדחף. ייתכן שהשינוי עדיין רק במחשב, שכבר מוזג ל־`base`, או שנבחרו ענפים הפוכים. אין ליצור commit ריק כדי לעקוף זאת. |
| PR מציג קבצים שלא התכוונת לשחרר | עצרי לפני merge. בדקי את ענף המקור; לשחרור חלקי נדרש ענף שחרור ייעודי. |
| **Checks failed** | פתחי את ה־job שנכשל, תקני את הסיבה ודחפי תיקון לענף המקור; המתיני להרצה חדשה. |
| **Merge conflict** | עצרי ופתרי את הקבצים המתנגשים. אל תשתמשי ב־force push או ב־**Discard changes** כדי לעקוף את הבעיה. |
| **deploy Skipped** | `HOSTINGER_DEPLOY_ENABLED` אינו `true`, או שהריצה אינה על `production`. בדקי את שניהם לפני הרצה ידנית. |

## נקודת עצירה

כל עוד את ממשיכה לשנות את האתר, השאירי את השינויים בענף העבודה או ב־Draft PR. אל תמזגי ל־`production` ואל תפעילי ידנית את workflow הפריסה. לפני שחרור חזרי ל[נושאים הפתוחים](OPEN_ISSUES.md) ול[תוכנית המימוש](IMPLEMENTATION_PLAN.md); חנות שנפתחת בדפדפן אינה לבדה מסלול הזמנה ותפעול סגור.

import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { observer } from 'mobx-react-lite';
import { Accordion, Anchor, Breadcrumbs, Button, Group, Menu, Modal, NumberInput, Stack, Switch, Text, TextInput } from '@mantine/core';
import { catalogStore as store } from './catalog.store.js';
import { bundlesStore } from './bundles.store.js';

export const CatalogBreadcrumbs = observer(function CatalogBreadcrumbs() {
  const category = store.selectedCategory;
  const bundle = bundlesStore.form;
  const saving = store.saving || bundlesStore.saving;
  return <Breadcrumbs separator="/" aria-label="מיקום בקטלוג" style={{ flexWrap: 'wrap' }}>
    {store.selectedCategoryId ? <Anchor component="button" type="button" disabled={saving} onClick={() => { if (!bundle || bundlesStore.close()) store.selectCategory(''); }}>קטגוריות</Anchor> : <Text>קטגוריות</Text>}
    {category && (store.product || bundle ? <Anchor component="button" type="button" disabled={saving} onClick={() => { if (bundle) bundlesStore.close(); else store.close(); }}>{category.name}</Anchor> :
      <Menu><Menu.Target><Button size="compact-sm" variant="subtle" disabled={store.saving}>{category.name} ▾</Button></Menu.Target>
        <Menu.Dropdown>{store.catalog?.categories.map((item) => <Menu.Item key={item.categoryId} onClick={() => store.selectCategory(item.categoryId)}>{item.name}</Menu.Item>)}</Menu.Dropdown>
      </Menu>)}
    {store.product && <Text aria-current="page">{store.product.productId ? store.product.name : 'מוצר חדש'}</Text>}
    {bundle && <Text aria-current="page">{bundle.bundleId ? bundle.name : 'מארז חדש'}</Text>}
  </Breadcrumbs>;
});

export const CatalogCategoryEditor = observer(function CatalogCategoryEditor() {
  const form = store.category;
  const [advanced, setAdvanced] = useState<string | null>(null);
  const location = useLocation(), navigate = useNavigate();
  const draft = location.state?.categoryDraft;
  const ready = Boolean(store.catalog) && !store.loading;
  useEffect(() => {
    if (!draft || !ready || store.saving) return;
    if (!store.category && !store.product && !bundlesStore.form && draft.action === 'category' && typeof draft.name === 'string') {
      store.editCategory();
      const category = store.category as typeof form;
      if (category) {
        category.name = draft.name.slice(0,100);
        if (draft.hidden) category.status = 'hidden';
        if (Number.isSafeInteger(draft.sortOrder) && draft.sortOrder >= 0) category.sortOrder = draft.sortOrder;
        setAdvanced(draft.hidden || draft.sortOrder != null ? 'advanced' : null);
      }
    } else { store.error = 'סיימי תחילה את העריכה הפתוחה ואז בקשי לפתוח קטגוריה.'; }
    navigate(location.pathname,{replace:true,state:null});
  }, [draft,ready,location.pathname,navigate,store.saving]);
  useEffect(() => { if (!form && !draft) setAdvanced(null); }, [form,draft]);
  return <Modal opened={!!form} onClose={() => store.closeCategory()} title={form?.categoryId ? 'עריכת קטגוריה' : 'קטגוריה חדשה'} centered>
    {form && <form onSubmit={(event) => { event.preventDefault(); void store.saveCategory(); }}><Stack>
      <TextInput label="שם הקטגוריה" required maxLength={100} disabled={store.saving} value={form.name} onChange={(event) => { form.name = event.currentTarget.value; }} />
      <Accordion variant="contained" value={advanced} onChange={setAdvanced}><Accordion.Item value="advanced">
        <Accordion.Control>הגדרות מתקדמות</Accordion.Control><Accordion.Panel><Stack>
          <NumberInput label="סדר הצגה" min={0} allowDecimal={false} disabled={store.saving} value={form.sortOrder} onChange={(value) => { form.sortOrder = Number(value); }} />
          <Switch label="הקטגוריה מוצגת באתר" disabled={store.saving} checked={form.status === 'active'} onChange={(event) => { form.status = event.currentTarget.checked ? 'active' : 'hidden'; }} />
        </Stack></Accordion.Panel>
      </Accordion.Item></Accordion>
      <Group><Button type="submit" loading={store.saving} disabled={!form.name.trim()}>שמירת קטגוריה</Button>
        <Button variant="subtle" disabled={store.saving} onClick={() => store.closeCategory()}>ביטול</Button></Group>
    </Stack></form>}
  </Modal>;
});

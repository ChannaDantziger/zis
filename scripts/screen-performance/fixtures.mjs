// Fixed read-only responses. No signed media, customer details or real administrator session.
import { getQaResponse } from '../../apps/storefront/tests/qa-fixtures.mjs';

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
export const productId = id(0), orderId = id(700);
const now = new Date().toISOString(), day = now.slice(0, 10);
const date = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const path = (n,small=false) => '/media/' + n % 24 + (small ? '.webp' : '.png');
const category = {categoryId:id(80), name:'QA קטגוריה', slug:'qa', status:'active', sortOrder:0};
const page = n => ({page:1,pageSize:24,totalItems:n,totalPages:1});
const business = {inventoryEnabled:true,storeOpen:true,lockMode:'open',lockMessage:null,minimumProductSubtotal:'0.00',
  maxAdvanceDays:30, dispatchTime:'12:00', sameDayCutoffTime:'10:00', workingDays:['sunday','monday','tuesday'],
  businessTimezone:'Asia/Jerusalem', blockHolidayEves:false,deliveryCalendarCountry:'IL', orderPreparationStatus:'ordered',
  orderSupportPhone:null, orderSupportEmail:null,orderSupportWhatsapp:null };
const questions = [{faqEntryId:id(510),question:'שאלה לבדיקה',answer:'תשובה לבדיקה',status:'active',sortOrder:1}];
const task = {taskId:id(300),source:'manual',title:'משימת בדיקה',description:null,status:'open',version:'1',createdAt:now,
  history:[],priority:'normal',orderId:null,resolvedAt:null};
const orders = Array.from({length:5},(_,i)=>({
  orderId:id(700+i),orderNumber:'QA-10'+i,status:'ordered',paymentStatus:'paid',deliveryDate:day,version:'1',
  total:'25.00',subtotal:'25.00',shippingTotal:'0.00',city:'עיר לדוגמה',address:'רחוב בדיקה',zoneName:'QA',
  itemSummary:'מוצר בדיקה',location:'עיר לדוגמה',hasOpenTask:false,allowedNextStatuses:['in_preparation'],
  packageCount:1,customerName:'לקוח בדיקה',customerEmail:'qa@example.invalid',customerPhone:'0000000000',
  deliveryAddress:{city:'עיר לדוגמה',street:'רחוב בדיקה',houseNumber:'1'},items:[{
    orderItemId:id(900+i),productId:id(i),productName:'מוצר בדיקה '+(i+1),variantName:null,categoryName:category.name,
    quantitySets:1,unitSetPrice:'25.00',lineTotal:'25.00',setSize:1,imageUrl:path(i)
  }],history:[],tasks:[],payments:[],bundles:[],createdAt:now,updatedAt:now,versionNumber:1
}));
const production = orders.map((o,i)=>({key:id(i),productId:id(i),productVariantId:null,productName:o.items[0].productName,
  variantName:null,imagePath:null,requiredUnits:1,orderCount:1,hasOpenTask:false}));
const reportOrders = orders.map(row=>({...row,address:row.deliveryAddress,transitionedAt:now}));
const photo = (i, after, admin=false) => ({imageId:id(200+i),imageType:'primary',url:path(i,admin&&after),
  ...(after? admin? {thumbnailStoragePath:'old/'+i+'.png.thumb.webp'}:{thumbnailUrl:path(i,true)}:{}),
  altText:'תמונת מוצר '+(i+1),sortOrder:0,storagePath:'old/'+i+'.png',version:'1',productVariantId:null});
const offer = {bundleId:id(605),categoryId:category.categoryId,categoryName:category.name,categorySlug:category.slug,
  name:'מארז לדוגמה',unitCount:3,description:null,status:'active',version:'1',compositionMode:'fixed',compositionReady:true,
  defaultComponents:[{productId:id(0),quantity:2},{productId:id(1),quantity:1}],images:[]};
function inventory(after) {
  const products = Array.from({length:20},(_,i)=>({productId:id(i),name:'מוצר בדיקה '+(i+1),
    categoryId:id(80+Math.max(0,Math.floor((i-1)/4))),description:'תיאור קצר',setSize:1,availableItems:20,pricePerUnit:'25.00',
    displayOrder:i,status:'active',version:'1',isVisible:true,visibilityReasons:[],images:[photo(i,after,true),...(i<4?[{...photo(i+20,after,true),imageType:"gallery",sortOrder:1}]:[])],variants:[]}));
  const categories = Array.from({length:6},(_,k)=>{
    const categoryId=id(80+k), rows=products.filter(product=>product.categoryId===categoryId);
    return {...category,categoryId,name:'קטגוריית בדיקה '+(k+1),productCount:rows.length,
      previewImages:rows.slice(0,4).map(item=>({...item.images[0],productId:item.productId,productName:item.name}))};
  });
  return {products,categories};
}
const catalogs = {before:inventory(false),after:inventory(true)};
export function response(url, version, galleryMode) {
  const galleryPhoto = i => {
    if (galleryMode) {
      const base = '/media/event-' + (i + 18);
      return galleryMode === 'original' ? {url:base+'.png'}
        : {url:base+'.web.webp',thumbnailUrl:base+'.webp'};
    }
    if (version !== 'after') return {url:path(i+18)};
    const url = path(i+18);
    return {url,thumbnailUrl:path(i+18,true)};
  };
  const after=version==='after', query=url.searchParams, route=url.pathname.replace(/^\/api/,'');
  const dayParam=query.get('date')||day;
  const { products, categories }=catalogs[version];
  if (/^\/admin\/categories\/[^/]+\/products\/bulk$/.test(route)) {
    const categoryId = route.split('/')[3];
    return { categoryId, categoryName:categories.find(c=>c.categoryId===categoryId)?.name,
      products:products.filter(p=>p.categoryId===categoryId) };
  }
  switch(route) {
    case '/admin/commerce/shell-settings': return {inventoryEnabled:true,orderSupportConfigured:true};
    case '/admin/commerce/settings': return {business,shippingZones:[],shippingRules:[],closures:[]};
    case '/admin/notifications/unread-count': return {unreadCount:0};
    case '/admin/notifications/preferences': return {pushNewOrderEnabled:true,pushActionRequiredEnabled:false};
    case '/admin/notifications': return {data:[],unreadCount:0,page:page(0)};
    case '/admin/home/orders':return {from:query.get('from'),to:query.get('to'),orders:orders.map((order,i)=>({...order,
      deliveryDate:query.get('from'),items:[{...order.items[0],imageUrl:path(i,after)}]}))};
    case '/admin/tasks': return {data:[task],page:page(1)};
    case '/admin/home/tasks': return [task];
    case '/admin/orders/page': {
      const counts = { ordered: orders.length, payment_pending: 0, in_preparation: 0, packed: 0,
        in_transit: 0, delivered: 0, approved: 0, cancelled: 0 };
      const matching = orders.filter(order => (!query.has('status') || order.status===query.get('status')) &&
        query.get('paymentFilter')!=='pending');
      const size=Number(query.get('pageSize') || 24);
      return { data: matching.slice(0,size).map(({items,...order})=>order), page: {...page(matching.length),pageSize:size},
        ...(query.get('includeStatusCounts')==='1' ? { statusCounts: counts } : {}) };
    }
    case '/admin/orders/'+orderId: return {...orders[0],items:[{...orders[0].items[0],imageUrl:path(0,after)}]};
    case '/admin/dashboard':return {date:dayParam,todayOrderCount:5,cancelledOrderCount:0,unreadNotificationCount:0,
      openTaskCount:1,statusCounts:[{status:'ordered',count:5}],openTasks:[task],nextOrders:orders,production};
    case '/admin/production':return production;
    case '/admin/reports/packing':case '/admin/reports/delivery':
      return {kind:route.split('/').at(-1),date:dayParam,generatedAt:now,orders:reportOrders};
    case '/admin/products': {
      const data=products.filter(product=>!query.has('categoryId')||product.categoryId===query.get('categoryId'));
      return {data,categories,page:1,pageSize:24,totalItems:data.length,...(after?{thumbnailSupported:true}:{})};
    }
    case '/admin/products/'+productId:return products[0];
    case '/admin/bundles':return [];
    case '/admin/faq':case '/faq':return {items:questions};
    case '/admin/event-gallery':return Array.from({length:6},(_,i)=>({imageId:id(i),sortOrder:i,...galleryPhoto(i),isFeatured:i===0,isActive:true}));
    case '/bundle-preview':return {bundles:[{...offer,images:[{...photo(6,false),isPrimary:true}]}],products:products.slice(0,5).map((item,i)=>({
      productId:item.productId,categoryId:category.categoryId,name:item.name,pricePerUnit:item.pricePerUnit,
      availableItems:20,image:{url:path(i,after),altText:item.name}}))};
    case '/shipping/zones':return {data:[{shippingZoneId:productId,name:'איזור בדיקה',city:'עיר לדוגמה',neighborhood:null}]};
    case '/delivery-dates':return {timezone:'Asia/Jerusalem',today:day,maxDate:date(14),availableDates:[date(2),date(3)]};
  }
  const result=getQaResponse(url,'open');
  if(result.status!==200)return undefined;
  const body=result.body;
  if(route==='/store-status')return {...body,minimumProductSubtotal:'0.00'};
  if(route==='/event-gallery')return {data:body.data.map((row,i)=>({...row,...galleryPhoto(i)}))};
  function product(item){
    const n=Number(item.productId.slice(-5));
    const main=photo(n,after);
    return {...item,primaryImage:main,gallery:[main,{...photo((n+1)%24,after),imageType:'gallery'}]};
  }
  if(route==='/catalog')return {...body,data:body.data.map(product)};
  if(route.startsWith('/catalog/'))return product(body);
  return body;
}

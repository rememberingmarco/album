import {setupCommunitySongs} from './community-songs.js';
import {selectedFilePreviews} from './upload-previews.js';
import {videoThumbnail} from './video-thumbnail.js';
import {applyPhotoFrame} from './memorial-framing.js';
import {displayKind,makeRendition,savePhotoDetail,voiceNoteUploadType} from './memorial-rendition.js';

const $=id=>document.getElementById(id);
const familyUpload=document.body.hasAttribute('data-family-upload');
const artworkUpload=document.body.hasAttribute('data-artwork-upload');
const languageKey=familyUpload?'marco-family-language':'marco-lang';
const copy={
en:{inMemory:"IN LOVING MEMORY",tagline:"A little piece of him, from all of us.",intro:"Every photo, every laugh, every story. We all carry a little piece of Marco with us. Help us bring those memories together and celebrate the life he shared with us.",photo:"Share photos & videos",photoSub:"The big moments and the little ones.",audio:"Share audio of Marco",audioSub:"His voice, his laugh, or a moment you recorded with him.",audioUpload:"Choose audio",record:"Record a memory",stop:"Stop recording",story:"Tell us a story",storySub:"Something about Marco you'll always remember.",storyPlaceholder:"A favorite memory, a funny moment, or a little context about your photos…",name:"Your name (optional)",namePlaceholder:"With love, from…",submit:"Share a little piece of Marco ♡",thanks:"Thank you for remembering Marco.",thanksSub:"Your memories mean more than you know. They have been safely received for his loved ones.",again:"Share another memory",forever:"Forever in our hearts.",remove:"Remove",retry:"Try again",loading:"Getting things ready…",not_ready:"The collection is not open for submissions yet.",empty:"Please add a memory, photo, video or recording.",too_large:"This file exceeds the upload service's supported size. Please keep the original and contact the organizers.",unsupported:"This file format isn't supported. Please try a photo, video or audio file.",challenge:"Please complete the security check and try again.",try_again:"We couldn't finish your upload. Keep this page open and tap Try again.",storage_full:"The collection is temporarily full. Please keep your originals and contact the organizers.",expired:"This upload session has expired. Reload the page to start again.",recording:"Recording your voice. Tap Stop recording when you're ready.",mic_error:"Microphone access is unavailable. You can upload an existing audio recording instead.",sending:"Sharing your memories… Please keep this page open.",offline:"We couldn't connect. Please check your internet connection and try again."},
es:{inMemory:"EN MEMORIA DE",tagline:"Un pedacito de él, de parte de todos nosotros.",intro:"Cada foto, cada risa, cada historia. Todos llevamos un pedacito de Marco con nosotros. Ayúdanos a juntar esos recuerdos y celebrar la vida que compartió con nosotros.",photo:"Comparte fotos y videos",photoSub:"Los grandes y pequeños momentos.",audio:"Comparte un audio de Marco",audioSub:"Su voz, su risa o un momento que grabaste con él.",audioUpload:"Elegir audio",record:"Grabar un recuerdo",stop:"Detener grabación",story:"Cuéntanos una historia",storySub:"Algo de Marco que siempre recordarás.",storyPlaceholder:"Un recuerdo especial, un momento divertido o un poco de contexto sobre tus fotos…",name:"Tu nombre (opcional)",namePlaceholder:"Con cariño, de parte de…",submit:"Comparte un pedacito de Marco ♡",thanks:"Gracias por recordar a Marco.",thanksSub:"Tus recuerdos significan más de lo que imaginas. Los hemos recibido para sus seres queridos.",again:"Compartir otro recuerdo",forever:"Por siempre en nuestros corazones.",remove:"Quitar",retry:"Intentar de nuevo",loading:"Preparando todo…",not_ready:"La colección aún no está abierta para recibir recuerdos.",empty:"Agrega un recuerdo, una foto, un video o una grabación.",too_large:"Este archivo supera el tamaño admitido por el servicio. Conserva el original y comunícate con los organizadores.",unsupported:"Este formato no es compatible. Intenta con una foto, un video o un archivo de audio.",challenge:"Completa la verificación de seguridad e inténtalo de nuevo.",try_again:"No pudimos terminar la carga. Mantén esta página abierta y toca Intentar de nuevo.",storage_full:"La colección está temporalmente llena. Conserva tus archivos originales y comunícate con los organizadores.",expired:"Esta sesión ha caducado. Recarga la página para comenzar de nuevo.",recording:"Grabando tu voz. Toca Detener grabación cuando termines.",mic_error:"No se pudo acceder al micrófono. Puedes subir una grabación existente.",sending:"Compartiendo tus recuerdos… Mantén esta página abierta.",offline:"No pudimos conectarnos. Revisa tu conexión e inténtalo de nuevo."}};
let lang=(navigator.language||'en').startsWith('es')?'es':'en';
try{lang=localStorage.getItem(languageKey)||localStorage.getItem('marco-lang')||lang;}catch{}
const requestedLanguage=new URLSearchParams(location.search).get('lang');
if(requestedLanguage==='en'||requestedLanguage==='es')lang=requestedLanguage;
if(lang!=='en'&&lang!=='es')lang='en';
const contextCopy={
en:{contextTitle:"Add a little context (optional)",contextHint:"All fields are optional. It's okay if you don't remember.",dateLabel:"When was this taken?",datePlaceholder:"e.g. Summer 2015",locationLabel:"Where was this taken?",peopleLabel:"Who is in this photo?",peoplePlaceholder:"Names of friends or family",locationPlaceholder:"e.g. San Francisco, CA",occasionLabel:"What was the occasion?",occasionPlaceholder:"e.g. Birthday, family BBQ, vacation",descriptionLabel:"Anything else you’d like to share?",descriptionPlaceholder:"Anything you remember about this moment...",applyContext:"Fill empty details on all selected photos and videos",contextSaved:"Details added"},
es:{contextTitle:"Agrega un poco de contexto (opcional)",contextHint:"Todos los campos son opcionales. No pasa nada si no recuerdas.",dateLabel:"¿Cuándo fue tomada?",datePlaceholder:"P. ej., verano de 2015",locationLabel:"¿Dónde fue tomada?",peopleLabel:"¿Quiénes aparecen en esta foto?",peoplePlaceholder:"Nombres de amigos o familiares",locationPlaceholder:"P. ej., San Francisco, CA",occasionLabel:"¿Cuál era la ocasión?",occasionPlaceholder:"P. ej., cumpleaños, reunión familiar, vacaciones",descriptionLabel:"¿Algo más que quieras compartir?",descriptionPlaceholder:"Lo que recuerdes de este momento...",applyContext:"Completar los detalles vacíos de todas las fotos y videos seleccionados",contextSaved:"Detalles agregados"}};
for(const language of ['en','es'])Object.assign(copy[language],contextCopy[language]);
Object.assign(copy.en,{rate_limited:"Too many submissions from this connection. Please try again later. Your memories are still here.",verifying:"Checking security…",verificationFailed:"Security verification did not load. Tap Retry security check below. Your memories are still here.",retrySecurity:"Retry security check",secureRequired:"Open the secure HTTPS website before submitting."});
Object.assign(copy.es,{rate_limited:"Demasiados envíos desde esta conexión. Inténtalo más tarde. Tus recuerdos siguen aquí.",verifying:"Verificando la seguridad…",verificationFailed:"No se pudo cargar la verificación. Toca Reintentar verificación. Tus recuerdos siguen aquí.",retrySecurity:"Reintentar verificación",secureRequired:"Abre el sitio seguro HTTPS antes de enviar."});
Object.assign(copy.en,{
  communityPlaylistName:'Songs We Remember Marco By',communityAdd:'Add a song',communityOpenYouTube:'Open playlist on YouTube',
  communityTracksLoading:'Loading songs…',communityNoTracks:'Be the first to add a song.',
  communityTrackListUnavailable:'The track list couldn’t load. You can still use the player or open the playlist on YouTube.',
  communityQuery:'Song title or artist',communitySearch:'Search YouTube',communitySearching:'Searching YouTube…',
  communityEmpty:'No songs found. Try a different title or artist.',communityResults:'YouTube search results',
  communityPrivacy:'YouTube and your privacy',
  communityPrivacySummary:'We use YouTube API Services. Search terms and selected videos go to YouTube. Search results may be kept for 15 minutes. The site uses a short-lived network identifier to limit abuse and remembers your agreement for this browser session. The embedded YouTube player may use cookies and show ads.',
  communityPrivacyAction:'I agree to this privacy notice and YouTube’s Terms of Service.',
  communityPrivacyContact:'Contact us with a privacy question or deletion request',
  communityGooglePrivacy:'Google Privacy Policy',communityYouTubeTerms:'YouTube Terms of Service',communityGoogleAccess:'Manage Google access',
  communityAddToYouTube:'Add to YouTube playlist',communityAdding:'Adding…',communityAdded:'Added to the playlist.',communityDuplicate:'This song is already on the playlist.',
  youtube_quota:'YouTube’s search or playlist limit was reached. Try again later.',
  youtube_unavailable:'YouTube is temporarily unavailable. Try again in a moment.',
  expired_song_search:'Search again to add this song.',song_in_progress:'This song is being added. Try again in a moment.'
});
Object.assign(copy.es,{
  communityPlaylistName:'Canciones para recordar a Marco',communityAdd:'Agregar una canción',communityOpenYouTube:'Abrir la lista en YouTube',
  communityTracksLoading:'Cargando canciones…',communityNoTracks:'Sé la primera persona en agregar una canción.',
  communityTrackListUnavailable:'No se pudo cargar la lista de canciones. Puedes usar el reproductor o abrir la lista en YouTube.',
  communityQuery:'Título de la canción o artista',communitySearch:'Buscar en YouTube',communitySearching:'Buscando en YouTube…',
  communityEmpty:'No encontramos canciones. Prueba con otro título o artista.',communityResults:'Resultados de YouTube',
  communityPrivacy:'YouTube y tu privacidad',
  communityPrivacySummary:'Usamos los Servicios de la API de YouTube. Los términos de búsqueda y los videos seleccionados se envían a YouTube. Los resultados pueden guardarse durante 15 minutos. El sitio usa un identificador de red temporal para limitar abusos y recuerda tu consentimiento durante esta sesión del navegador. El reproductor de YouTube puede usar cookies y mostrar anuncios.',
  communityPrivacyAction:'Acepto este aviso de privacidad y los Términos del Servicio de YouTube.',
  communityPrivacyContact:'Contáctanos para preguntas de privacidad o solicitudes de eliminación',
  communityGooglePrivacy:'Política de Privacidad de Google',communityYouTubeTerms:'Términos del Servicio de YouTube',communityGoogleAccess:'Administrar acceso de Google',
  communityAddToYouTube:'Agregar a la lista de YouTube',communityAdding:'Agregando…',communityAdded:'Agregada a la lista.',communityDuplicate:'Esta canción ya está en la lista.',
  youtube_quota:'Se alcanzó el límite de YouTube. Intenta más tarde.',
  youtube_unavailable:'YouTube no está disponible por el momento. Intenta de nuevo en unos minutos.',
  expired_song_search:'Vuelve a buscar para agregar esta canción.',song_in_progress:'Esta canción se está agregando. Intenta de nuevo en un momento.'
});
Object.assign(copy.en,{undoRemove:'Undo removal',fileRemoved:'File removed.',recordingEmpty:'No audio was captured. Try recording again.'});
Object.assign(copy.es,{undoRemove:'Deshacer eliminación',fileRemoved:'Archivo quitado.',recordingEmpty:'No se grabó audio. Intenta grabar otra vez.'});
Object.assign(copy.en,{
  photoName:'Photo name (optional)',photoNameExample:'e.g. Marco at the beach',
  selectedPhoto:'Photo',selectedVideo:'Video',zoomPhoto:'Actual size',fitPhoto:'Fit photo',
  addMemory:'Add a memory',addStory:'Add a story',storyLabel:'Your story',shareStory:'Share story',
  storyPlaceholder:'Something about Marco you’ll always remember…',storySaved:'Thank you for sharing your story.',
  storyRecordingTitle:'Recording title (optional)',
  recordStory:'Record your story',recordStoryAgain:'Record again',removeStoryRecording:'Remove recording',
  previewStoryRecording:'Preview your recording',playStoryRecording:'Play voice recording',
  storyPublicNote:'Share a written story, a recording, or both. What you share here appears on the public memorial.',
  emptyStory:'Write a story or record one to share.',
  storySending:'Sharing your story…',contactFamily:'Contact the family',supportFamily:'Support Marco’s family',supportFundraiser:'GoFundMe fundraiser',supportDonate:'Donate',memorialVideoTitle:'Marco’s tribute video',memories:'Memories',stories:'Stories',
  memoryPhotos:'Photos',voiceNotes:'Voice Notes',playVoiceNote:'Play voice note',closeVoiceNote:'Close voice note',emptyVoiceNotes:'No voice notes yet.',
  recordMarcoAudio:'Record audio',recordAudioHint:'Tap Record audio, then play Marco’s clip on another device near your microphone.',
  recordingMarcoAudio:'Recording now. Tap Stop recording when the clip ends.',recordingReady:'Recording ready. Listen back before sharing.',
  voiceNoteNeedsAudio:'Choose an audio file for Voice Notes. To share a video, use Share photos & videos.',
  voiceNoteTitle:'Title (optional)',voiceNoteTitleExample:'e.g. Marco says hi',voiceNoteDate:'Recording date (optional)',untitledVoiceNote:'Voice note',
  audioDescription:'Description (optional)',audioDescriptionPlaceholder:'Who’s speaking or what’s happening?',
  readStory:'Read more',closeStory:'Show less',showFewerStories:'Show fewer stories',anonymousStory:'Anonymous',
  artSubmit:'Share artwork',addArtwork:'Add artwork',backToArtwork:'Back to Marco’s art',seeArtwork:'See Marco’s art',artworkTitle:'Artwork title (optional)',artworkDate:'When was it made? (optional)',
  artwork:'Marco’s art',playlist:'Playlists',playlistTracks:'Playlist tracks',openYouTubeMusic:'Open in YouTube Music',openSpotify:'Open in Spotify',viewAll:'See all',allMedia:'All',photosOnly:'Photos',videosOnly:'Videos',
  galleryPage:'Page {page} of {pages}',mediaFilter:'Filter memories',emptyPhotos:'No photos to show.',emptyVideos:'No videos to show.',backToGallery:'Back to gallery',openPhoto:'Open photo',openVideo:'Open video',
  memoryDate:'Date',memoryPeople:'People',memoryLocation:'Location',memoryOccasion:'Occasion',
  close:'Close',previous:'Previous',next:'Next',watchMontage:'Watch on YouTube',thanksSub:'Thank you for sharing a little piece of Marco.',
  memorialUnavailable:'Shared memories and uploads are temporarily unavailable.',
  database_daily_limit:'Sharing is temporarily unavailable. Please try again later.',
  preparingMedia:'Your files are saved. Keep this page open while we prepare them for the memorial.',mediaPending:'Your originals were received. Some photos or videos still need a display copy.'
});
Object.assign(copy.es,{
  photoName:'Nombre de la foto (opcional)',photoNameExample:'P. ej., Marco en la playa',
  selectedPhoto:'Foto',selectedVideo:'Video',zoomPhoto:'Tamaño real',fitPhoto:'Ajustar foto',
  addMemory:'Agrega un recuerdo',addStory:'Agrega una historia',storyLabel:'Tu historia',shareStory:'Compartir historia',
  storyPlaceholder:'Algo de Marco que siempre recordarás…',storySaved:'Gracias por compartir tu historia.',
  storyRecordingTitle:'Título de la grabación (opcional)',
  recordStory:'Graba tu historia',recordStoryAgain:'Volver a grabar',removeStoryRecording:'Quitar grabación',
  previewStoryRecording:'Escucha tu grabación',playStoryRecording:'Reproducir grabación de voz',
  storyPublicNote:'Comparte una historia escrita, una grabación o ambas. Lo que compartas aquí aparece en el memorial público.',
  emptyStory:'Escribe o graba una historia para compartirla.',
  storySending:'Compartiendo tu historia…',contactFamily:'Contacta a la familia',supportFamily:'Apoya a la familia de Marco',supportFundraiser:'Colecta en GoFundMe',supportDonate:'Donar',memorialVideoTitle:'Video en homenaje a Marco',memories:'Recuerdos',stories:'Historias',
  memoryPhotos:'Fotos',voiceNotes:'Notas de voz',playVoiceNote:'Reproducir nota de voz',closeVoiceNote:'Cerrar nota de voz',emptyVoiceNotes:'Aún no hay notas de voz.',
  recordMarcoAudio:'Grabar audio',recordAudioHint:'Toca Grabar audio y luego reproduce el clip de Marco en otro dispositivo cerca del micrófono.',
  recordingMarcoAudio:'Grabando. Toca Detener grabación cuando termine el clip.',recordingReady:'Grabación lista. Escúchala antes de compartirla.',
  voiceNoteNeedsAudio:'Elige un archivo de audio para Notas de voz. Para compartir un video, usa Comparte fotos y videos.',
  voiceNoteTitle:'Título (opcional)',voiceNoteTitleExample:'P. ej., Marco manda un saludo',voiceNoteDate:'Fecha de grabación (opcional)',untitledVoiceNote:'Nota de voz',
  audioDescription:'Descripción (opcional)',audioDescriptionPlaceholder:'¿Quién habla o qué está pasando?',
  readStory:'Leer más',closeStory:'Mostrar menos',showFewerStories:'Mostrar menos historias',anonymousStory:'Anónimo',
  artSubmit:'Compartir arte',addArtwork:'Agregar arte',backToArtwork:'Volver al arte de Marco',seeArtwork:'Ver el arte de Marco',artworkTitle:'Título de la obra (opcional)',artworkDate:'¿Cuándo se hizo? (opcional)',
  artwork:'El arte de Marco',playlist:'Listas de reproducción',playlistTracks:'Canciones de la lista',openYouTubeMusic:'Abrir en YouTube Music',openSpotify:'Abrir en Spotify',viewAll:'Ver todo',allMedia:'Todo',photosOnly:'Fotos',videosOnly:'Videos',
  galleryPage:'Página {page} de {pages}',mediaFilter:'Filtrar recuerdos',emptyPhotos:'No hay fotos para mostrar.',emptyVideos:'No hay videos para mostrar.',backToGallery:'Volver a la galería',openPhoto:'Abrir foto',openVideo:'Abrir video',
  memoryDate:'Fecha',memoryPeople:'Personas',memoryLocation:'Lugar',memoryOccasion:'Ocasión',
  close:'Cerrar',previous:'Anterior',next:'Siguiente',watchMontage:'Ver en YouTube',thanksSub:'Gracias por compartir un pedacito de Marco.',
  memorialUnavailable:'Los recuerdos compartidos y las cargas no están disponibles por ahora.',
  database_daily_limit:'Por ahora no se pueden compartir recuerdos. Inténtalo más tarde.',
  preparingMedia:'Tus archivos se guardaron. Deja esta página abierta mientras los preparamos para el memorial.',mediaPending:'Recibimos tus archivos originales. Algunas fotos o videos aún necesitan una copia para mostrarse.'
});
Object.assign(copy.en,{
  backToFamily:'Back to family memories',seeFamilyMemories:'See family memories',
  uploadedBy:'Uploaded by (optional)',uploaderExample:'Name of the person who uploaded this',
  addPhotos:'Choose photos & videos',addRecording:'Add a voice recording',
  saveMemories:'Save memories',savedMemories:'Your memories are saved.',
  saveAnother:'Add another memory',showOnHomepage:'Show on the homepage',
  startingUpload:'Starting your upload. Keep this page open.',finishingUpload:'Confirming your files were saved. Keep this page open.',
  transferringUpload:'Uploading your files. Keep this page open.',uploadProgress:'Files transferred',
  uploadSaved:'Upload complete. Your original files are saved.',uploadComplete:'Upload complete. Your files are saved. You can leave this page.',
  uploadSetupFailed:'Couldn’t load uploads. Tap Try again.'
});
Object.assign(copy.es,{
  backToFamily:'Volver a los recuerdos de la familia',seeFamilyMemories:'Ver los recuerdos de la familia',
  uploadedBy:'Subido por (opcional)',uploaderExample:'Nombre de la persona que lo subió',
  addPhotos:'Elige fotos y videos',addRecording:'Agrega una grabación de voz',
  saveMemories:'Guardar recuerdos',savedMemories:'Tus recuerdos se guardaron.',
  saveAnother:'Agrega otro recuerdo',showOnHomepage:'Mostrar en la página principal',
  startingUpload:'Estamos iniciando la carga. Deja esta página abierta.',finishingUpload:'Estamos confirmando que tus archivos se guardaron. Deja esta página abierta.',
  transferringUpload:'Estamos subiendo tus archivos. Deja esta página abierta.',uploadProgress:'Archivos transferidos',
  uploadSaved:'Carga completa. Tus archivos originales se guardaron.',uploadComplete:'Carga completa. Tus archivos se guardaron. Ya puedes salir de esta página.',
  uploadSetupFailed:'No se pudo cargar el formulario. Toca Intentar de nuevo.'
});
if(familyUpload){
  $('record').dataset.t='record';
  $('record').removeAttribute('aria-describedby');
  $('recordAudioHint').hidden=true;
  const labels={photo:'addPhotos',audio:'addRecording',name:'uploadedBy',submit:'saveMemories',thanks:'savedMemories',again:'saveAnother'};
  $('name').dataset.placeholder='uploaderExample';
  for(const element of document.querySelectorAll('[data-t]')){
    if(labels[element.dataset.t])element.dataset.t=labels[element.dataset.t];
  }
  document.querySelector('[data-t=thanksSub]').hidden=true;
}
if(artworkUpload){
  document.querySelector('#contribute > summary').dataset.t='addArtwork';
  for(const element of document.querySelectorAll('.audio-choice,.audio-actions,#recordAudioHint'))element.hidden=true;
}
let storySession,storySending=false,storyStatus='',storyAudio=null,storyAudioUrl='',storyRecorder=null,familyBatchKey;
let verificationState='loading',verifyTimer,setupGeneration=0;
const verificationNotice=document.createElement('div');
verificationNotice.id='verificationNotice';verificationNotice.setAttribute('role','status');
const verificationText=document.createElement('p');
const verificationRetry=document.createElement('button');verificationRetry.type='button';verificationRetry.className='small-button';
verificationRetry.onclick=()=>setup();
verificationNotice.append(verificationText,verificationRetry);
$('challenge').after(verificationNotice);
function verificationUI(){
  verificationNotice.hidden=!!session||verificationState==='ready';
  verificationText.textContent=translate(verificationState==='failed'?(familyUpload?'uploadSetupFailed':'verificationFailed'):verificationState==='insecure'?'secureRequired':'verifying');
  verificationRetry.textContent=translate(familyUpload?'retry':'retrySecurity');verificationRetry.hidden=verificationState!=='failed';
}
function verifyState(value){verificationState=value;verificationUI();updateSubmit();}
const contexts=new Map(),expanded=new Set(),mediaFiles=new Set();
const recordedMemories=new WeakSet(),recordingPreviewUrls=[];
const uploadPreviews=selectedFilePreviews();
const fileNotice=document.createElement('div');
fileNotice.className='archive-actions';
fileNotice.hidden=true;
const fileNoticeText=document.createElement('span');
fileNoticeText.setAttribute('role','status');
const undoRemoval=document.createElement('button');
undoRemoval.type='button';
undoRemoval.className='small-button';
fileNotice.append(fileNoticeText,undoRemoval);
$('files').after(fileNotice);
let removedFile, requestingMic=false;
function renderFileNotice(){
  fileNotice.hidden=!removedFile||busy||Boolean(session)||batchOffset>0||!!familyBatchKey;
  fileNoticeText.textContent=removedFile?translate('fileRemoved'):'';
  undoRemoval.textContent=translate('undoRemove');
  undoRemoval.disabled=Boolean(recording)||requestingMic;
}
undoRemoval.onclick=()=>{
  if(!removedFile||busy||session||batchOffset||familyBatchKey||recording||requestingMic)return;
  const {file,index,context,open,visual}=removedFile;
  removedFile=null;
  files.splice(index,0,file);
  if(context)contexts.set(file,context);
  if(open)expanded.add(file);
  if(visual)mediaFiles.add(file);
  if(recordedMemories.has(file))setMemoryRecordingStatus('recordingReady');
  drawFiles();
  $('files').children[index]?.querySelector('button')?.focus();
};
let renditionJobs=[],displayWork=Promise.resolve(),displayReceipt;
let files=[],config=null,challenge='',busy=false,session=null,recording=null,statusKey='',doneBytes=0,batchOffset=0;
const translate=k=>copy[lang][k]||copy[lang].try_again;
function setStatus(k){statusKey=k;$('status').textContent=k?translate(k):'';}
function updateSubmit(){
  $('submit').disabled=busy||!!recording||requestingMic||!config?.enabled||(!familyUpload&&!session&&!batchOffset&&!challenge);
  $('record').disabled=busy||!!session||batchOffset>0||!!familyBatchKey||requestingMic||!!storyRecorder;
  updateStoryVoice();
  verificationUI();
  renderFileNotice();
  $('submit').textContent=translate(!busy&&['try_again','offline'].includes(statusKey)?'retry':familyUpload?'saveMemories':artworkUpload?'artSubmit':'submit');
}
const descriptionLimit=1500;
const contextFields=[['approximate_date','dateLabel','datePlaceholder',120],['location','locationLabel','locationPlaceholder',200],['people','peopleLabel','peoplePlaceholder',500],['occasion','occasionLabel','occasionPlaceholder',200],['description','descriptionLabel','descriptionPlaceholder',descriptionLimit]];
const hasContext=f=>contextFields.some(([key])=>contexts.get(f)?.[key]?.trim());
function drawFiles(){
  renderFileNotice();
  const uploadLocked=busy||Boolean(session)||batchOffset>0||!!familyBatchKey;
  uploadPreviews.reset(files);
  for(const url of recordingPreviewUrls.splice(0))URL.revokeObjectURL(url);
  $('files').replaceChildren();
  const visualCount=mediaFiles.size;
  files.forEach((f,i)=>{
    const li=document.createElement('li'),head=document.createElement('div'),label=document.createElement('span'),remove=document.createElement('button');
    const kind=mediaFiles.has(f)?displayKind(f):'';
    const summary=document.createElement('div'),info=document.createElement('div');
    summary.className='upload-file-summary';
    info.className='upload-file-info';
    if(kind){
      const preview=document.createElement('div'),image=document.createElement('img');
      preview.className='upload-file-preview';
      preview.textContent=translate(kind==='video'?'selectedVideo':'selectedPhoto');
      if(kind==='video')preview.classList.add('is-video');
      preview.setAttribute('aria-hidden','true');
      image.alt='';image.hidden=true;
      preview.append(image);summary.append(preview);
      uploadPreviews.watch(image,f,kind);
    }
    summary.append(info);li.append(summary);
    li.className='file-entry';head.className='file-heading';
    label.textContent=f.name+' · '+(f.size/1_000_000).toFixed(1)+' MB';
    remove.type='button';remove.textContent=translate('remove');remove.disabled=uploadLocked||!!recording;
    remove.onclick=()=>{
      removedFile={file:f,index:i,context:contexts.get(f),open:expanded.has(f),visual:mediaFiles.has(f)};
      contexts.delete(f);expanded.delete(f);mediaFiles.delete(f);files.splice(i,1);
      if(recordedMemories.has(f)&&!files.some(file=>recordedMemories.has(file)))setMemoryRecordingStatus('');
      drawFiles();
      if(!undoRemoval.disabled)undoRemoval.focus();
    };
    head.append(label,remove);info.append(head);
    const values=contexts.get(f)||{};
    contexts.set(f,values);
    if(mediaFiles.has(f)){
      if(kind==='image'||artworkUpload){
        const field=document.createElement('label'),label=document.createElement('span'),input=document.createElement('input');
        field.className='context-fields upload-photo-name';
        label.textContent=translate(artworkUpload?'artworkTitle':'photoName');
        input.type='text';
        input.maxLength=120;
        input.value=values.display_name||'';
        input.placeholder=artworkUpload?'':translate('photoNameExample');
        input.disabled=uploadLocked;
        input.oninput=()=>{values.display_name=input.value;};
        field.append(label,input);
        info.append(field);
        if(familyUpload){
          const sharing=document.createElement('label'),checkbox=document.createElement('input');
          checkbox.type='checkbox';checkbox.checked=values.show_on_homepage!==false;
          checkbox.disabled=uploadLocked;
          checkbox.onchange=()=>{values.show_on_homepage=checkbox.checked;};
          sharing.className='consent';
          sharing.append(checkbox,document.createTextNode(translate('showOnHomepage')));
          li.append(sharing);
        }
      }
      const details=document.createElement('details'),summary=document.createElement('summary'),hint=document.createElement('p'),fields=document.createElement('div');
      details.className='file-context';details.open=expanded.has(f);
      const summaryText=()=>translate('contextTitle')+(hasContext(f)?' · '+translate('contextSaved'):'');
      summary.textContent=summaryText();hint.className='context-hint';hint.textContent=translate('contextHint');fields.className='context-fields';
      details.ontoggle=()=>{if(details.open)expanded.add(f);else expanded.delete(f);};
      for(const [key,labelKey,placeholder,max] of contextFields){
        if(artworkUpload&&!['approximate_date','description'].includes(key))continue;
        const field=document.createElement('label'),caption=document.createElement('span'),input=document.createElement(key==='description'?'textarea':'input');
        caption.textContent=translate(artworkUpload&&key==='approximate_date'?'artworkDate':labelKey);input.value=values[key]||'';input.placeholder=translate(placeholder);input.maxLength=max;input.disabled=uploadLocked;
        if(key==='description')input.rows=3;else input.type='text';
        input.oninput=()=>{values[key]=input.value;summary.textContent=summaryText();};
        field.append(caption,input);fields.append(field);
      }
      details.append(summary,hint,fields);
      if(visualCount>1){
        const apply=document.createElement('button');apply.type='button';apply.className='context-apply';apply.textContent=translate('applyContext');apply.disabled=uploadLocked;
        apply.onclick=()=>{
          for(const other of files){if(other===f||!mediaFiles.has(other))continue;const previous=contexts.get(other)||{};for(const [key] of contextFields){if(!String(previous[key]||'').trim()&&String(values[key]||'').trim())previous[key]=values[key];}contexts.set(other,previous);}
          drawFiles();
        };details.append(apply);
      }
      li.append(details);
    }else{
      const fields=document.createElement('div');
      fields.className='context-fields audio-upload-description';
      if(recordedMemories.has(f)){
        const preview=document.createElement('audio');
        preview.className='story-audio';
        preview.controls=true;
        preview.preload='metadata';
        preview.setAttribute('aria-label',translate('previewStoryRecording'));
        preview.src=URL.createObjectURL(f);
        recordingPreviewUrls.push(preview.src);
        info.append(preview);
      }
      for(const [key,labelKey,type,placeholder,max] of [
        ['display_name','voiceNoteTitle','text','voiceNoteTitleExample',120],
        ['approximate_date','voiceNoteDate','date'],
        ['description','audioDescription','textarea','audioDescriptionPlaceholder',descriptionLimit]
      ]){
        const label=document.createElement('label'),caption=document.createElement('span');
        const input=document.createElement(type==='textarea'?'textarea':'input');
        caption.textContent=translate(labelKey);
        if(type==='textarea')input.rows=2;else input.type=type;
        if(placeholder)input.placeholder=translate(placeholder);
        if(max)input.maxLength=max;
        input.value=values[key]||'';
        input.disabled=uploadLocked;
        input.oninput=()=>{values[key]=input.value;};
        label.append(caption,input);
        fields.append(label);
      }
      info.append(fields);
    }
    $('files').append(li);
  });
}
function setLanguage(value){
  lang=value;document.documentElement.lang=lang;
  try{localStorage.setItem(languageKey,lang);}catch{}
  translateMemorial(document);
  for(const el of document.querySelectorAll('[data-placeholder]'))el.placeholder=translate(el.dataset.placeholder);
  $('en').setAttribute('aria-pressed',String(lang==='en'));$('es').setAttribute('aria-pressed',String(lang==='es'));
  updateMemoryRecorder();
  if($('storyStatus'))$('storyStatus').textContent=storyStatus?translate(storyStatus):'';
  setStatus(statusKey);drawFiles();updateSubmit();
}
function chooseLanguage(value){
  const url=new URL(location.href);
  url.searchParams.set('lang',value);
  history.replaceState(history.state,'',url);
  setLanguage(value);
}
$('en').onclick=()=>chooseLanguage('en');$('es').onclick=()=>chooseLanguage('es');
function addFiles(incoming,isVisual=false){
  if(busy||session||batchOffset||familyBatchKey)return;
  const selected=Array.from(incoming).filter(f=>f.size>0);
  if(selected.some(f=>!(/^(image|video|audio)\//i.test(f.type)||/\.(jpg|jpeg|png|gif|webp|heic|heif|avif|bmp|mp4|mov|webm|m4v|mpg|avi|mp3|m4a|aac|wav|ogg|flac|caf|opus|3gp)$/i.test(f.name)))){setStatus('unsupported');return;}
  const combined=files.concat(selected.filter(f=>!files.some(old=>old.name===f.name&&old.size===f.size&&old.lastModified===f.lastModified)));
  if(config?.maxFile&&combined.some(f=>f.size>config.maxFile)){setStatus('too_large');return;}
  const newFiles=combined.filter(f=>!files.includes(f));for(const f of newFiles){if(isVisual&&!f.type.startsWith('audio/'))mediaFiles.add(f);}
  if(artworkUpload)for(const file of newFiles)expanded.add(file);
  if(newFiles.some(f=>mediaFiles.has(f))&&!files.some(f=>mediaFiles.has(f)))expanded.add(newFiles.find(f=>mediaFiles.has(f)));
  if(newFiles.some(f=>removedFile&&f.name===removedFile.file.name&&f.size===removedFile.file.size&&f.lastModified===removedFile.file.lastModified))removedFile=null;
  files=combined;drawFiles();setStatus('');
}
for(const id of ['photos','audio'])$(id).addEventListener('change',e=>{addFiles(e.target.files,id==='photos');e.target.value='';});
async function captureVoice({canStart,onStart,onSaved,onError,name}){
  if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined')throw Error();
  const stream=await navigator.mediaDevices.getUserMedia({audio:true});
  const release=()=>stream.getTracks().forEach(track=>track.stop());
  if(!canStart()){release();return;}
  try{
    const options=['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus'];
    const mime=options.find(type=>MediaRecorder.isTypeSupported(type));
    const rec=new MediaRecorder(stream,mime?{mimeType:mime}:undefined),chunks=[];
    let settled=false;
    rec.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
    rec.onstop=()=>{
      if(settled)return;
      settled=true;
      release();
      const type=(rec.mimeType||chunks[0]?.type||'audio/webm').split(';')[0];
      const ext=type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':'webm';
      onSaved(new File(chunks,name+'-'+Date.now()+'.'+ext,{type}));
    };
    rec.onerror=()=>{
      if(settled)return;
      settled=true;
      release();
      onError();
    };
    rec.start(1000);
    onStart(rec);
  }catch(error){release();throw error;}
}

let memoryRecordingStatus='';
function updateMemoryRecorder(){
  $('record').textContent=translate(recording?'stop':familyUpload?'record':'recordMarcoAudio');
  $('recordAudioStatus').textContent=memoryRecordingStatus?translate(memoryRecordingStatus):'';
}
function setMemoryRecordingStatus(key){
  memoryRecordingStatus=key;
  updateMemoryRecorder();
}

$('record').onclick=async()=>{
  if(recording){if(recording.state==='recording')recording.stop();return;}
  if(busy||session||batchOffset||familyBatchKey||requestingMic||storyRecorder)return;
  requestingMic=true;
  updateSubmit();
  const failed=()=>{recording=null;setMemoryRecordingStatus('mic_error');updateSubmit();};
  try{
    await captureVoice({
      name:'voice-memory',
      canStart:()=>!busy&&!session&&!batchOffset,
      onStart:rec=>{recording=rec;setMemoryRecordingStatus(familyUpload?'recording':'recordingMarcoAudio');},
      onSaved:file=>{
        recording=null;
        if(file.size){
          recordedMemories.add(file);
          addFiles([file]);
          setMemoryRecordingStatus(files.includes(file)?'recordingReady':'');
        }else setMemoryRecordingStatus('recordingEmpty');
        updateSubmit();
      },
      onError:failed
    });
  }catch{failed();}
  finally{requestingMic=false;drawFiles();updateSubmit();}
};
function freeze(frozen){for(const id of ['photos','audio','record','name'])$(id).disabled=frozen;drawFiles();}
async function request(path,options={},retries=0){
  let response;
  try{response=await fetch(path,{...options,cache:'no-store',...(familyUpload?{signal:AbortSignal.timeout(120000)}:{})});}catch(e){if(retries)return request(path,options,retries-1);throw Error('offline');}
  if(!response.ok&&response.status>=500&&retries&&path!=='/api/start'){await new Promise(r=>setTimeout(r,500));return request(path,options,retries-1);}
  let result;try{result=await response.json();}catch{throw Error('try_again');}
  if(!response.ok)throw Object.assign(Error(result.error||'try_again'),{status:response.status});
  return result;
}
function resetChallenge(){challenge='';setup();}
async function setup(){
  const generation=++setupGeneration;
  clearTimeout(verifyTimer);challenge='';verifyState('loading');
  if(!window.isSecureContext){verifyState('insecure');return;}
  try{
    config=await request(familyUpload?'/api/family/upload-config':'/api/config');
    if(generation!==setupGeneration)return;
    if(!config.enabled){setStatus('not_ready');verifyState('failed');return;}
    if(familyUpload){verifyState('ready');return;}
    const result=await request('/api/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
    if(generation!==setupGeneration)return;
    challenge=result.ticket;verifyState('ready');
    verifyTimer=setTimeout(()=>{if(!busy&&!session)setup();},45*60*1000);
  }catch(error){
    if(generation===setupGeneration){
      if(error.message==='database_daily_limit')setStatus(error.message);
      verifyState('failed');
    }
  }
}
async function makeFamilyPhotoRendition(file){
  let timeout;
  try{
    return await Promise.race([makeRendition(file,'image'),new Promise((_,reject)=>{
      timeout=setTimeout(()=>reject(Error('Display copy preparation timed out')),15000);
    })]);
  }finally{clearTimeout(timeout);}
}
function showProgress(total){
  const percent=total?Math.min(100,Math.floor(100*doneBytes/total)):0;
  $('uploadProgress').hidden=false;
  $('progress').value=percent;
  $('uploadPercent').textContent=percent+'%';
}

async function uploadOriginals(batch,upload,headers,onProgress){
  let nextFile=0,failure;
  async function transfer(){
    while(!failure&&nextFile<batch.length){
      const index=nextFile++;
      if(upload.completed[index])continue;
      const file=batch[index],entry=upload.files[index];
      const id=encodeURIComponent(entry.id),partSize=entry.partSize||upload.partSize;
      try{
        for(let partNumber=upload.next[index];partNumber<=entry.parts;partNumber++){
          const part=file.slice((partNumber-1)*partSize,Math.min(partNumber*partSize,file.size));
          await request('/api/part?file='+id+'&part='+partNumber,{method:'PUT',headers,body:part},2);
          upload.next[index]=partNumber+1;
          onProgress?.(part.size);
          if(failure)return;
        }
        await request('/api/complete-file?file='+id,{method:'POST',headers},2);
        upload.completed[index]=true;
      }catch(error){failure??=error;}
    }
  }
  await Promise.all([transfer(),transfer(),transfer()]);
  if(failure)throw failure;
}

function displayStatus(key){
  const notice=$('mediaPending');
  notice.hidden=!key;
  notice.dataset.t=key||'mediaPending';
  notice.textContent=key?translate(key):'';
}
function prepareGalleryAfterSave(jobs,uploadComplete=false){
  const receipt={};
  displayReceipt=receipt;
  function updateReceipt(key){
    if(displayReceipt!==receipt)return;
    displayStatus(key);
    if(uploadComplete){
      const notice=$('uploadReceipt');
      notice.dataset.t=key==='preparingMedia'?'uploadSaved':'uploadComplete';
      notice.textContent=translate(notice.dataset.t);
    }
  }
  updateReceipt(jobs.length?'preparingMedia':'');
  if(!jobs.length){
    if(!familyUpload&&!artworkUpload)void refreshHomepage();
    return;
  }
  displayWork=displayWork.then(async()=>{
    let needsPreview=false;
    for(const {file,id,headers} of jobs){
      const kind=displayKind(file);
      const url='/api/public-rendition?file='+encodeURIComponent(id);
      let rendition;
      const savePoster=async source=>{
        const poster=await videoThumbnail(source);
        await request(url+'&poster=1',{
          method:'PUT',headers:{...headers,'Content-Type':poster.type},body:poster
        },1);
      };
      const originalPoster=kind==='video'?savePoster(file).then(()=>true,()=>false):null;
      if(!familyUpload||kind==='image'){
        try{
          rendition=familyUpload?await makeFamilyPhotoRendition(file):await makeRendition(file);
          await request(url,{
            method:'PUT',headers:{...headers,'Content-Type':rendition.type},body:rendition
          },familyUpload?0:2);
        }catch{needsPreview=true;}
      }
      if(kind==='image'&&rendition){
        try{await savePhotoDetail(file,url,headers,AbortSignal.timeout?.(30000));}
        catch{needsPreview=true;}
      }
      if(originalPoster&&!(await originalPoster)){
        try{
          if(rendition)await savePoster(rendition);
          else needsPreview=true;
        }catch{needsPreview=true;}
      }
    }
    updateReceipt(needsPreview?'mediaPending':'');
    if(!familyUpload&&!artworkUpload)await refreshHomepage();
  });
}
$('memoryForm').addEventListener('submit',async e=>{
  e.preventDefault();if(busy||recording||requestingMic)return;
  if(!files.length){setStatus('empty');return;}
  if(!familyUpload&&!session&&!batchOffset&&!challenge){setStatus('challenge');return;}
  busy=true;freeze(true);setStatus('startingUpload');updateSubmit();
  const total=files.reduce((sum,f)=>sum+f.size,0);
  showProgress(total);
  try{
    const mediaTypes=new Map(await Promise.all(files.map(async file=>[
      file,familyUpload||mediaFiles.has(file)?file.type:await voiceNoteUploadType(file)
    ])));
    do{
      const batch=files.slice(batchOffset,batchOffset+(config.manifestBatchSize||20));
      if(!session){
        setStatus('startingUpload');
        if(!familyUpload&&(batchOffset>0||!challenge)){const ticket=await request('/api/ticket',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});challenge=ticket.ticket;}
        familyBatchKey=familyUpload?(familyBatchKey||crypto.randomUUID()):undefined;
        const source=familyUpload?{batch_key:familyBatchKey+':'+batchOffset}:{public_contribution:'memory',challenge,...(artworkUpload?{collection:'artwork'}:{})};
        const data={name:$('name').value,...source,lang,files:batch.map(f=>{
          const {display_name,show_on_homepage,...context}=contexts.get(f)||{};
          return {name:f.name,type:mediaTypes.get(f),size:f.size,context,...(display_name?.trim()?{display_name}:{}),
            ...(familyUpload&&displayKind(f)==='image'&&show_on_homepage!==false?{show_on_homepage:true}:{})};
        })};
        const result=await request(familyUpload?'/api/family/import':'/api/start',{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
        },familyUpload?1:0);
        session={...result,next:result.files.map(f=>f.next||1),completed:result.files.map(f=>!!f.completed)};
        if(familyUpload){
          doneBytes=files.slice(0,batchOffset).reduce((sum,file)=>sum+file.size,0)+batch.reduce((sum,file,i)=>
            sum+(session.completed[i]?file.size:Math.min(file.size,(session.next[i]-1)*(session.files[i].partSize||session.partSize))),0);
        }
      }
      setStatus('transferringUpload');
      showProgress(total);
      const headers={Authorization:'Bearer '+session.token};
      await uploadOriginals(batch,session,headers,bytes=>{doneBytes+=bytes;showProgress(total);});
      setStatus('finishingUpload');
      await request('/api/finish',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({id:session.id})},2);
      for(const [index,file] of batch.entries()){
        const kind=mediaTypes.get(file)?.startsWith('audio/')?'':displayKind(file);
        if(kind&&(!familyUpload||kind==='video'||contexts.get(file)?.show_on_homepage!==false)){
          renditionJobs.push({file,id:session.files[index].id,headers});
        }
      }
      batchOffset+=batch.length;session=null;
    }while(batchOffset<files.length);
    batchOffset=0;doneBytes=0;familyBatchKey=undefined;
    session=null;removedFile=null;
    $('memoryForm').reset();
    $('memoryForm').hidden=true;
    files=[];contexts.clear();expanded.clear();mediaFiles.clear();setStatus('');
    prepareGalleryAfterSave(renditionJobs,true);
    $('thankYou').hidden=false;
    $('thankYou').scrollIntoView({block:'center'});
    if(familyUpload)$('familyUploadDone').hidden=false;
    if(artworkUpload)$('artworkUploadDone').hidden=false;
    renditionJobs=[];
  }catch(e){
    if(renditionJobs.length){
      prepareGalleryAfterSave(renditionJobs);
      renditionJobs=[];
    }
    const key=Object.hasOwn(copy.en,e.message)?e.message:'try_again';
    setStatus(session&&!['expired','storage_full'].includes(key)?'try_again':key);
    if(familyUpload&&!session&&!batchOffset&&e.status>=400&&e.status<500&&e.status!==409)familyBatchKey=undefined;
    if(!familyUpload&&!session&&!batchOffset){freeze(false);resetChallenge();}else if(!session){challenge='';}
  }finally{busy=false;freeze(!!session||batchOffset>0||!!familyBatchKey);updateSubmit();}
});
$('again').onclick=()=>{
  if(familyUpload)$('familyUploadDone').hidden=true;
  if(artworkUpload)$('artworkUploadDone').hidden=true;
  session=null;batchOffset=0;removedFile=null;displayReceipt=null;renditionJobs=[];files=[];contexts.clear();expanded.clear();mediaFiles.clear();doneBytes=0;$('memoryForm').reset();$('memoryForm').hidden=false;$('thankYou').hidden=true;$('uploadProgress').hidden=true;freeze(false);setStatus('');setMemoryRecordingStatus('');resetChallenge();$('contribute').querySelector('summary').focus();
};
window.addEventListener('beforeunload',e=>{if(busy||session||batchOffset||recording||files.length||storySending||storySession||storyAudio||storyRecorder||requestingMic||$('story')?.value.trim()||$('storyName')?.value.trim()||$('name').value.trim()){e.preventDefault();e.returnValue='';}});
function translateMemorial(root){
  const dates=root.querySelectorAll('.voice-note-date,.story-recording-date');
  if(dates.length){
    const format=new Intl.DateTimeFormat(lang==='es'?'es-US':'en-US',{dateStyle:'medium',timeZone:'America/Los_Angeles'});
    for(const date of dates)date.textContent=format.format(new Date(date.dateTime));
  }
  for(const el of root.querySelectorAll('[data-t]'))el.textContent=translate(el.dataset.t);
  for(const el of root.querySelectorAll('[data-title]')){
    const label=translate(el.dataset.title);
    el.setAttribute('aria-label',el.dataset.photoName?label+' · '+el.dataset.photoName:label);
  }
}

const storyObserver=new ResizeObserver(entries=>{
  for(const {target:body} of entries){
    const toggle=body.parentElement.querySelector('[data-story-toggle]');
    toggle.hidden=body.classList.contains('story-preview')&&body.scrollHeight<=body.clientHeight+1;
  }
});
function observeStoryPreviews(){
  storyObserver.disconnect();
  for(const body of document.querySelectorAll('[data-story-body]'))storyObserver.observe(body);
}

async function refreshHomepage(){
  try{
    const response=await fetch('/',{cache:'no-store'});
    if(!response.ok)return;
    const updated=new DOMParser().parseFromString(await response.text(),'text/html');
    for(const [id,anchor] of [['voice-notes','contribute'],['memories','voice-notes'],['stories','add-story']]){
      const replacement=updated.getElementById(id),existing=$(id);
      if(!replacement){existing?.remove();continue;}
      translateMemorial(replacement);
      if(id==='voice-notes')for(const audio of existing?.querySelectorAll('audio')||[])audio.pause();
      if(existing)existing.replaceWith(replacement);
      else ($(anchor)||$('contribute')).before(replacement);
    }
    observeStoryPreviews();
  }catch{/* The contribution was accepted. The next visit will load the updated homepage. */}
}

function setStoryStatus(key){
  storyStatus=key;
  $('storyStatus').textContent=key?translate(key):'';
}
function updateStoryVoice(){
  const record=$('storyRecord');
  if(!record)return;
  const locked=storySending||Boolean(storySession);
  const key=storyRecorder?'stop':storyAudio?'recordStoryAgain':'recordStory';
  record.dataset.t=key;
  record.textContent=translate(key);
  record.disabled=locked||requestingMic||Boolean(recording);
  $('storyRemoveAudio').hidden=!storyAudio;
  $('storyRemoveAudio').disabled=locked||requestingMic||Boolean(storyRecorder);
  $('shareStory').disabled=storySending||requestingMic||Boolean(storyRecorder);
  $('story').disabled=$('storyName').disabled=locked;
  $('storyRecordingTitle').disabled=$('storyRecordingDate').disabled=locked||Boolean(storyRecorder);
}
function setStoryAudio(file,recordedAt){
  const preview=$('storyAudioPreview');
  if(!preview)return;
  preview.pause();
  preview.removeAttribute('src');
  if(storyAudioUrl)URL.revokeObjectURL(storyAudioUrl);
  storyAudio=file;
  storyAudioUrl=file?URL.createObjectURL(file):'';
  if(storyAudioUrl)preview.src=storyAudioUrl;
  else preview.load();
  preview.hidden=!file;
  $('storyRecordingDetails').hidden=!file;
  $('storyRecordingDate').value=recordedAt?new Date(recordedAt.getTime()-recordedAt.getTimezoneOffset()*60000).toISOString().slice(0,10):'';
  if(!file)$('storyRecordingTitle').value='';
}
$('storyRecord')?.addEventListener('click',async()=>{
  if(storyRecorder){if(storyRecorder.state==='recording')storyRecorder.stop();return;}
  if(storySending||storySession||requestingMic||recording)return;
  requestingMic=true;
  $('storyAudioPreview').pause();
  let recordedAt;
  updateSubmit();
  const failed=()=>{storyRecorder=null;setStoryStatus('mic_error');updateSubmit();};
  try{
    await captureVoice({
      name:'voice-story',
      canStart:()=>$('add-story').open&&!storySending&&!storySession,
      onStart:rec=>{storyRecorder=rec;recordedAt=new Date();setStoryStatus('recording');},
      onSaved:file=>{
        storyRecorder=null;
        if(file.size){setStoryAudio(file,recordedAt);setStoryStatus('');}
        else setStoryStatus('recordingEmpty');
        updateSubmit();
      },
      onError:failed
    });
  }catch{failed();}
  finally{requestingMic=false;updateSubmit();}
});
$('add-story')?.addEventListener('toggle',()=>{
  if(!$('add-story').open&&storyRecorder?.state==='recording')storyRecorder.stop();
});
$('storyRemoveAudio')?.addEventListener('click',()=>{
  setStoryAudio(null);
  setStoryStatus('');
  updateStoryVoice();
});
$('storyForm')?.addEventListener('submit',async event=>{
  event.preventDefault();
  if(storySending||storyRecorder||requestingMic)return;
  const story=$('story').value.trim();
  if(!story&&!storyAudio){setStoryStatus('emptyStory');$('story').focus();return;}
  const voice=storyAudio;
  storySending=true;
  updateStoryVoice();
  setStoryStatus('storySending');
  const headers={'Content-Type':'application/json'};
  try{
    if(!storySession){
      const {ticket}=await request('/api/ticket',{method:'POST',headers,body:'{}'});
      const upload=await request('/api/start',{method:'POST',headers,
        body:JSON.stringify({name:$('storyName').value,story,public_contribution:'story',lang,challenge:ticket,
          files:voice?[{name:voice.name,type:voice.type,size:voice.size,display_name:$('storyRecordingTitle').value,
            context:{approximate_date:$('storyRecordingDate').value}}]:[]})});
      storySession={...upload,next:upload.files.map(()=>1),completed:upload.files.map(()=>false)};
    }
    const auth={Authorization:'Bearer '+storySession.token};
    if(voice)await uploadOriginals([voice],storySession,auth);
    await request('/api/finish',{method:'POST',headers:{...headers,...auth},body:JSON.stringify({id:storySession.id})},2);
    storySession=null;
    setStoryAudio(null);
    $('storyForm').reset();
    setStoryStatus('storySaved');
    await refreshHomepage();
  }catch(error){
    if(error.message==='expired')storySession=null;
    setStoryStatus(error.message);
  }finally{
    storySending=false;
    updateStoryVoice();
  }
});
$('story')?.addEventListener('input',()=>setStoryStatus(''));

function galleryButton(key,labelOnly=false){
  const button=document.createElement('button');
  button.type='button';
  button.className='small-button';
  if(labelOnly){
    button.dataset.title=key;
    button.textContent='×';
  }else button.dataset.t=key;
  return button;
}

const gallery=document.createElement('dialog');
gallery.className='memory-viewer public-gallery-dialog';
gallery.setAttribute('aria-labelledby','public-gallery-title');
const galleryHeader=document.createElement('header');
galleryHeader.className='gallery-header';
const galleryTitle=document.createElement('h2');
galleryTitle.id='public-gallery-title';
const closeGallery=galleryButton('close',true);
closeGallery.classList.add('gallery-close');
galleryHeader.append(galleryTitle,closeGallery);
const galleryFilters=document.createElement('div');
galleryFilters.className='gallery-filters';
galleryFilters.setAttribute('role','group');
galleryFilters.dataset.title='mediaFilter';
const galleryItems=document.createElement('div');
galleryItems.className='public-gallery';
const galleryEmpty=document.createElement('p');
galleryEmpty.className='gallery-empty';
galleryEmpty.setAttribute('role','status');
const filters=new Map([
  ['all',galleryButton('allMedia')],
  ['image',galleryButton('photosOnly')],
  ['video',galleryButton('videosOnly')]
]);
let galleryOpener, galleryLoadingFrame;
const artworkWideGrid=window.matchMedia('(min-width:740px)');
const artworkPager=document.createElement('div');
artworkPager.className='artwork-pager';
artworkPager.hidden=true;
const artworkPrevious=galleryButton('previous'),artworkNext=galleryButton('next');
const artworkPageLabel=document.createElement('span');
artworkPageLabel.setAttribute('role','status');
artworkPager.append(artworkPrevious,artworkPageLabel,artworkNext);
let galleryFilter='all',artworkPage=0;
const isArtworkGallery=()=>galleryOpener?.dataset.openGallery==='artwork';
const matchingGalleryItems=()=>[...galleryItems.children].filter(tile=>galleryFilter==='all'||tile.dataset.view===galleryFilter);
function loadGalleryMedia(){
  cancelAnimationFrame(galleryLoadingFrame);
  if(!gallery.open)return;
  galleryLoadingFrame=requestAnimationFrame(()=>{
    if(!gallery.open)return;
    const viewport=gallery.getBoundingClientRect();
    const visible=[...galleryItems.querySelectorAll('[data-gallery-src]')].filter(media=>{
      if(media.closest('[hidden]'))return false;
      const bounds=media.getBoundingClientRect();
      return bounds.height>0&&bounds.bottom>=viewport.top-48&&bounds.top<=viewport.bottom+48;
    });
    for(const media of visible){
      if(media.closest('[data-view="video"]')){
        media.addEventListener('error',()=>{media.hidden=true;},{once:true});
      }
      media.src=media.dataset.gallerySrc;
      delete media.dataset.gallerySrc;
    }
  });
}
gallery.addEventListener('scroll',loadGalleryMedia,{passive:true});
window.addEventListener('resize',loadGalleryMedia);
function showGalleryPage(){
  const matches=matchingGalleryItems();
  const artwork=isArtworkGallery();
  // Keep the page size aligned with two rows at the gallery grid's breakpoint.
  const pageSize=artworkWideGrid.matches?8:6;
  const pages=Math.max(1,Math.ceil(matches.length/pageSize));
  artworkPage=Math.min(artworkPage,pages-1);
  const visible=new Set(artwork?matches.slice(artworkPage*pageSize,(artworkPage+1)*pageSize):matches);
  for(const tile of galleryItems.children)tile.hidden=!visible.has(tile);
  galleryEmpty.dataset.t=galleryFilter==='video'?'emptyVideos':'emptyPhotos';
  galleryEmpty.textContent=translate(galleryEmpty.dataset.t);
  galleryEmpty.hidden=visible.size>0;
  artworkPager.hidden=!artwork||pages<=1;
  if(artwork&&!artworkPager.hidden){
    artworkPrevious.disabled=artworkPage===0;
    artworkNext.disabled=artworkPage===pages-1;
    artworkPageLabel.textContent=translate('galleryPage').replace('{page}',artworkPage+1).replace('{pages}',pages);
  }
  loadGalleryMedia();
}
function filterGallery(kind){
  galleryFilter=kind;
  artworkPage=0;
  for(const [value,button] of filters)button.setAttribute('aria-pressed',String(kind===value));
  showGalleryPage();
}
function turnArtworkPage(offset){
  artworkPage+=offset;
  gallery.scrollTop=0;
  showGalleryPage();
}
artworkPrevious.onclick=()=>turnArtworkPage(-1);
artworkNext.onclick=()=>turnArtworkPage(1);
artworkWideGrid.addEventListener('change',()=>{
  if(gallery.open&&isArtworkGallery())showGalleryPage();
});
for(const [kind,button] of filters){
  button.onclick=()=>filterGallery(kind);
  galleryFilters.append(button);
}
gallery.append(galleryHeader,galleryFilters,galleryItems,galleryEmpty,artworkPager);
document.body.append(gallery);
closeGallery.onclick=()=>gallery.close();
gallery.addEventListener('close',()=>{
  cancelAnimationFrame(galleryLoadingFrame);
  for(const audio of galleryItems.querySelectorAll('audio'))audio.pause();
  galleryItems.replaceChildren();
  galleryOpener?.focus();
});

const viewer=document.createElement('dialog');
viewer.className='memory-viewer memorial-gallery-dialog';
viewer.dataset.title='memories';
const viewerControls=document.createElement('div');
viewerControls.className='viewer-top';
const viewerMedia=document.createElement('div');
viewerMedia.className='gallery-viewer-stage';
const zoomPhoto=galleryButton('zoomPhoto');
zoomPhoto.hidden=true;
const viewerPhotoName=document.createElement('h2');
viewerPhotoName.className='viewer-photo-title';
const viewerCaption=document.createElement('p');
viewerCaption.className='viewer-caption';
const viewerDetails=document.createElement('dl');
viewerDetails.className='viewer-details';
const [previous,close,next]=['previous','close','next'].map(key=>galleryButton(key));
viewerControls.append(previous,close,next);
viewer.append(viewerControls,viewerMedia,zoomPhoto,viewerPhotoName,viewerCaption,viewerDetails);
document.body.append(viewer);
let tiles=[],selected=0,openedFrom,detailController,detailUrl;
function resetViewerImage(){
  detailController?.abort();
  detailController=null;
  viewerMedia.replaceChildren();
  if(detailUrl)URL.revokeObjectURL(detailUrl);
  detailUrl=null;
  viewerMedia.classList.remove('is-zoomed');
  zoomPhoto.hidden=true;
  zoomPhoto.dataset.t='zoomPhoto';
  zoomPhoto.textContent=translate('zoomPhoto');
}
zoomPhoto.onclick=()=>{
  const zoomed=viewerMedia.classList.toggle('is-zoomed');
  zoomPhoto.dataset.t=zoomed?'fitPhoto':'zoomPhoto';
  zoomPhoto.textContent=translate(zoomPhoto.dataset.t);
  if(!zoomed)viewerMedia.scrollTo(0,0);
};
async function openPhotoDetail(tile){
  const controller=new AbortController();
  detailController=controller;
  const timer=setTimeout(()=>controller.abort(),15000);
  let url;
  try{
    const response=await fetch(tile.dataset.photoDetail,{signal:controller.signal});
    if(!response.ok||!response.headers.get('Content-Type')?.startsWith('image/'))return;
    const blob=await response.blob();
    if(controller.signal.aborted)return;
    url=URL.createObjectURL(blob);
    const media=new Image();
    media.className='viewer-media';
    media.alt=tile.dataset.photoName||'';
    media.src=url;
    await media.decode();
    if(controller.signal.aborted||detailController!==controller)return;
    viewerMedia.replaceChildren(media);
    detailUrl=url;
    url=null;
    zoomPhoto.hidden=false;
  }catch{/* The smaller photograph stays visible if the detail copy is unavailable. */}
  finally{
    clearTimeout(timer);
    if(url)URL.revokeObjectURL(url);
  }
}
function showMedia(index){
  selected=index;
  const tile=tiles[index];
  resetViewerImage();
  const media=document.createElement(tile.dataset.view==='video'?'video':'img');
  media.className='viewer-media';
  if(media.tagName==='VIDEO'){media.controls=true;media.playsInline=true;}
  else media.alt=tile.dataset.photoName||'';
  media.src=tile.dataset.photoThumb||tile.getAttribute('href');
  viewerMedia.replaceChildren(media);
  if(tile.dataset.photoDetail)void openPhotoDetail(tile);
  viewerPhotoName.textContent=tile.dataset.photoName||'';
  viewerPhotoName.hidden=!viewerPhotoName.textContent;
  viewerCaption.textContent=tile.dataset.description||'';
  viewerCaption.hidden=!viewerCaption.textContent.trim();
  viewerDetails.replaceChildren();
  for(const key of ['memoryDate','memoryPeople','memoryLocation','memoryOccasion']){
    const value=tile.dataset[key]?.trim();
    if(!value)continue;
    const label=document.createElement('dt'),detail=document.createElement('dd');
    label.dataset.t=key;
    label.textContent=translate(key);
    detail.textContent=value;
    viewerDetails.append(label,detail);
  }
  viewerDetails.hidden=!viewerDetails.childElementCount;
  viewer.scrollTop=0;
  previous.disabled=index===0;
  next.disabled=index===tiles.length-1;
}
previous.onclick=()=>showMedia(selected-1);
next.onclick=()=>showMedia(selected+1);
close.onclick=()=>viewer.close();
viewer.addEventListener('close',()=>{resetViewerImage();openedFrom?.focus();});
viewer.addEventListener('keydown',event=>{
  if(event.target.tagName==='VIDEO')return;
  if(event.key==='ArrowLeft'&&!previous.disabled)previous.click();
  if(event.key==='ArrowRight'&&!next.disabled)next.click();
});
document.addEventListener('click',event=>{
  const storyToggle=event.target.closest('[data-story-toggle]');
  if(storyToggle){
    const body=$(storyToggle.getAttribute('aria-controls'));
    const expanded=!body.classList.toggle('story-preview');
    storyToggle.setAttribute('aria-expanded',String(expanded));
    storyToggle.dataset.t=expanded?'closeStory':'readStory';
    storyToggle.textContent=translate(storyToggle.dataset.t);
    return;
  }
  const track=event.target.closest('[data-playlist-track]');
  if(track&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey){
    const player=track.closest('.memorial-playlist')?.querySelector('iframe');
    if(player){
      event.preventDefault();
      player.src=track.dataset.playlistTrack;
      player.scrollIntoView({block:'nearest'});
    }
    return;
  }
  const voiceSummary=event.target.closest('.voice-note > summary');
  if(voiceSummary){
    event.preventDefault();
    const note=voiceSummary.parentElement;
    const audio=note.querySelector('audio');
    if(note.open){
      audio.pause();
      note.open=false;
    }else{
      for(const previous of document.querySelectorAll('.voice-note[open]')){
        previous.querySelector('audio').pause();
        previous.open=false;
      }
      note.open=true;
      void audio.play().catch(()=>{});
    }
    return;
  }
  const opener=event.target.closest('[data-open-gallery]');
  if(opener){
    galleryOpener=opener;
    galleryTitle.dataset.t=opener.dataset.openGallery;
    galleryFilters.hidden=!['memories','artwork'].includes(opener.dataset.openGallery);
    const voiceGallery=opener.dataset.openGallery==='voiceNotes';
    galleryItems.classList.toggle('voice-note-list',voiceGallery);
    if(voiceGallery)for(const audio of opener.closest('#voice-notes').querySelectorAll('audio'))audio.pause();
    const items=opener.closest('.memorial-section').querySelector('[data-gallery-items]');
    galleryItems.replaceChildren(items.content.cloneNode(true));
    for(const image of galleryItems.querySelectorAll('[data-frame-x]')){
      applyPhotoFrame(image,{x:image.dataset.frameX,y:image.dataset.frameY,zoom:image.dataset.frameZoom});
    }
    translateMemorial(gallery);
    gallery.showModal();
    gallery.scrollTop=0;
    filterGallery('all');
    closeGallery.focus();
    return;
  }
  const tile=event.target.closest('[data-view]');
  if(!tile||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  openedFrom=tile;
  const inGallery=galleryItems.contains(tile);
  tiles=inGallery?matchingGalleryItems():
    [...tile.closest('.memorial-section').querySelector('[data-gallery-items]').content.querySelectorAll(tile.closest('#artwork')?'[data-view]':'[data-view=image]')];
  const href=tile.getAttribute('href');
  close.dataset.t=inGallery?'backToGallery':'close';
  close.textContent=translate(close.dataset.t);
  showMedia(tiles.findIndex(item=>item.getAttribute('href')===href));
  viewer.showModal();
  close.focus();
});

setupCommunitySongs({translate,request});
observeStoryPreviews();
setLanguage(lang);setup();

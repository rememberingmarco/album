import {t} from './family-language.js';

export function attachLocationSuggestions(input){
  const choices=document.createElement('div');
  choices.className='archive-actions';
  choices.setAttribute('role','group');
  choices.setAttribute('aria-label',t("Saved locations"));
  choices.hidden=true;
  input.parentElement.after(choices);
  let locations=[],request,selected;

  function draw(){
    const query=input.value.trim().toLocaleLowerCase();
    if(input.value===selected){choices.hidden=true;return;}
    const matches=locations.filter(location=>{
      const normalized=location.toLocaleLowerCase();
      return normalized!==query&&normalized.includes(query);
    }).slice(0,6);
    choices.replaceChildren(...matches.map(location=>{
      const button=document.createElement('button');
      button.type='button';
      button.className='small-button';
      button.textContent=location;
      button.onclick=()=>{
        if(input.matches(':disabled'))return;
        selected=input.value=location;
        input.focus();
        input.dispatchEvent(new Event('input',{bubbles:true}));
        choices.hidden=true;
      };
      return button;
    }));
    choices.hidden=!matches.length;
  }

  input.addEventListener('focus',()=>{
    if(request)return;
    request=fetch('/api/family/locations',{cache:'no-store'})
      .then(response=>response.ok?response.json():null)
      .then(data=>{
        if(!Array.isArray(data?.locations))return;
        locations=data.locations;
        if(document.activeElement===input)draw();
      })
      .catch(()=>{})
      .finally(()=>{request=null;});
  });
  input.addEventListener('input',draw);
  // Keep focus on the field when a suggestion is picked by touch or mouse.
  choices.addEventListener('pointerdown',event=>event.preventDefault());
  function hideAfterLeaving(event){
    if(event.relatedTarget!==input&&!choices.contains(event.relatedTarget))choices.hidden=true;
  }
  input.addEventListener('focusout',hideAfterLeaving);
  choices.addEventListener('focusout',hideAfterLeaving);
}

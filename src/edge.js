import portal from './worker.js';
import editor from './editor-vendor.generated.js';

export default {
  fetch(request, env, context) {
    return portal.fetch(request, env, context, editor);
  },
  scheduled: portal.scheduled
};

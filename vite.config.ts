import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
export default defineConfig({
  root:'web',plugins:[vue()],
  server:{fs:{allow:['web','node_modules']},host:'127.0.0.1', strictPort:true, proxy:{'/api':'http://127.0.0.1:3100'}}
})


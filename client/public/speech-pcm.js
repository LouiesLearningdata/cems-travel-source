/* Tencent ASR: mono PCM, 16 kHz, 16 bit, 200 ms packets. No audio is persisted. */
class CemsPcmProcessor extends AudioWorkletProcessor {
  constructor(){super();this.samples=[];this.phase=0;this.sum=0;this.count=0;this.port.onmessage=e=>{if(e.data==='flush'){this.send(true)}}}
  send(flush=false){if(this.samples.length){const buffer=new ArrayBuffer(this.samples.length*2),view=new DataView(buffer);this.samples.forEach((s,i)=>view.setInt16(i*2,Math.max(-32768,Math.min(32767,Math.round(s*32767))),true));this.port.postMessage({buffer,flush},[buffer]);this.samples=[]}else if(flush)this.port.postMessage({flush:true})}
  process(inputs){const channel=inputs[0]?.[0];if(!channel)return true;for(const sample of channel){this.sum+=sample;this.count++;this.phase+=16000;if(this.phase>=sampleRate){this.samples.push(this.sum/this.count);this.phase-=sampleRate;this.sum=0;this.count=0;if(this.samples.length===3200)this.send()}}return true}
}
registerProcessor('cems-pcm',CemsPcmProcessor)

import { randomUUID } from 'node:crypto';

export function textReply(text) {
  return [{type:'message', role:'assistant', status:'completed', content:[{type:'output_text', text}]}];
}
// The gate lets UI tests observe the first fragment before the answer is complete.
export function streamModel(round) {
  const usage = {inputTokens:1,outputTokens:1,totalTokens:2};
  return {
    async getResponse(request) {
      const {output} = await round(request);
      return {usage,output};
    },
    async *getStreamedResponse(request) {
      const {chunks = [],output,afterFirst,beforeText} = await round(request);
      yield {type:'response_started'};
      await beforeText?.();
      for (const [i,delta] of chunks.entries()) {
        yield {type:'output_text_delta',delta};
        if (i === 0) await afterFirst?.();
      }
      yield {type:'response_done',response:{id:randomUUID(),usage,output}};
    },
  };
}

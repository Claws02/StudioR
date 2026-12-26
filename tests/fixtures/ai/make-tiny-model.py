"""Makes the smallest file llama.cpp accepts: one layer of random numbers. It writes nonsense, which is enough to test loading and streaming.
Run: pip install gguf numpy; python3 tests/fixtures/ai/make-tiny-model.py"""
import numpy as np, gguf
V=['<unk>','<s>','</s>']+['<0x%02X>'%i for i in range(256)]+['▁']+list('abcdefghijklmnopqrstuvwxyz')
n=len(V); e=32
w=gguf.GGUFWriter('tests/fixtures/ai/tiny-random.gguf','llama'); w.add_name('tiny-random'); w.add_context_length(32768); w.add_embedding_length(e); w.add_block_count(1); w.add_feed_forward_length(64); w.add_head_count(4); w.add_head_count_kv(4); w.add_layer_norm_rms_eps(1e-5); w.add_rope_dimension_count(8); w.add_vocab_size(n)
w.add_tokenizer_model('llama'); w.add_token_list(V); w.add_token_scores([0.0]*3+[0.0]*256+[-float(i) for i in range(n-259)]); w.add_token_types([2,3,3]+[6]*256+[1]*(n-259)); w.add_bos_token_id(1); w.add_eos_token_id(2); w.add_unk_token_id(0)
w.add_chat_template("{% for m in messages %}{{ m['content'] }}\n{% endfor %}")
r=np.random.default_rng(1); T=lambda *s:(r.normal(0,0.05,s)).astype(np.float32)
# The first number of every token is a constant, and only letters score well on it, so the model never picks the stop token by chance.
emb,out=T(n,e),T(n,e); emb[:,0]=1; out[:,0]=-2; out[259:,0]=2
w.add_tensor('token_embd.weight',emb); w.add_tensor('output_norm.weight',np.ones(e,np.float32)); w.add_tensor('output.weight',out)
for k,s in {'attn_norm':(e,),'attn_q':(e,e),'attn_k':(e,e),'attn_v':(e,e),'attn_output':(e,e),'ffn_norm':(e,),'ffn_gate':(64,e),'ffn_up':(64,e),'ffn_down':(e,64)}.items(): w.add_tensor(f'blk.0.{k}.weight',T(*s))
w.write_header_to_file(); w.write_kv_data_to_file(); w.write_tensors_to_file(); w.close()

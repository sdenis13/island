import numpy as np, subprocess, sys
from scipy.signal import fftconvolve, butter, sosfilt, resample_poly
from scipy.io import wavfile
SR=44100; rng=np.random.default_rng(4)
def ir(secs,pre,damp):
    n=int(SR*secs); out=[]
    for ch in range(2):
        x=rng.standard_normal(n); t=np.arange(n)/SR
        lo=sosfilt(butter(1,damp,fs=SR,output='sos'),x); y=lo*np.exp(-6.9*t/secs)+ (x-lo)*0.25*np.exp(-6.9*t/(secs*0.35))
        y=sosfilt(butter(1,180,'hp',fs=SR,output='sos'),y); y=np.concatenate([np.zeros(int(pre*SR)),y]); out.append(y/np.sqrt((y**2).sum()))
    return out
for name,secs,wet in [('11-tremolo-one-line',2.8,.4),('12-tremolo-over-picking',2.4,.34),('15-tremolo-night',3.4,.5)]:
    d=np.fromfile(name+'.f32',np.float32).reshape(-1,3).astype(np.float64); s=d[:,:2]
    s=sosfilt(butter(3,150,'hp',fs=SR,output='sos'),s,axis=0); s=sosfilt(butter(1,9500,fs=SR,output='sos'),s,axis=0)
    s=s+0.6*sosfilt(butter(1,1800,'hp',fs=SR,output='sos'),s,axis=0)
    s/=np.abs(s).max(); I=ir(secs,.022,4500)
    w=np.stack([fftconvolve(s[:,c]*.8+s[:,1-c]*.2,I[c])[:len(s)] for c in (0,1)],1)
    m=s+wet*w*1.6; low=d[:,2:3]
    if np.abs(low).max()>0: m=m+low*0.55
    m=np.tanh(m/np.abs(m).max()*1.5); f=int(SR*3); m[-f:]*=np.linspace(1,0,f)[:,None]**1.5
    wavfile.write(name+'.wav',SR,(m/np.abs(m).max()*.89*32767).astype(np.int16))

# 写在纸上的数学

行内公式可以写成 $E=mc^2$，也支持 \(a^2+b^2=c^2\)。

## 二次方程

当 $a\ne 0$ 时，方程 $ax^2+bx+c=0$ 的解为：

$$
x=\frac{-b\pm\sqrt{b^2-4ac}}{2a}
$$

## 积分和求和

\[
\int_0^1 x^2\,\mathrm{d}x=\frac13
\qquad
\sum_{k=1}^n k=\frac{n(n+1)}2
\]

## 矩阵

$$
A=\begin{pmatrix}1&2\\3&4\end{pmatrix},\qquad \det A=-2
$$

## 多行推导

```math
\begin{aligned}
(a+b)^2&=(a+b)(a+b)\\
&=a^2+2ab+b^2
\end{aligned}
```

## 分段函数

$$
f(x)=\begin{cases}x^2,&x\ge0\\-x,&x<0\end{cases}
$$

| 名称 | 公式 |
| --- | --- |
| 平均数 | $\bar{x}=\frac{1}{n}\sum_{i=1}^{n}x_i$ |
| 圆的面积 | $S=\pi r^2$ |

普通行内代码 `$x^2$` 保持字面内容，价格 \$5 和 \$10 也不会被当作公式。

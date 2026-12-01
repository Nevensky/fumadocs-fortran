C     Fixed form: a conditional line in columns 1 and 2, and a cpp name.
      SUBROUTINE OLD(N)
      INTEGER N
#ifdef __MPI
      INCLUDE 'mpif.h'
#endif
C$    N = OMP_GET_MAX_THREADS()
C$OMP PARALLEL
C$OMP END PARALLEL
      END
